/*
 * Local stand-in for the API Gateway HTTP API in front of match-engine, tournament-service and league-service (D6): CORS,
 * the routes, the JWT authorizer, and the Lambda proxy integration. Never part of the Lambda image.
 *
 * Listens where the Java service did (port 8080), so the UI's MATCH_ENGINE_URL doesn't change. For each request:
 * answer a CORS preflight itself; answer 404 if no route matches (each service's src/routes.ts, the lists the real API
 * is built from); otherwise authorize the bearer token as the JWT authorizer would (401 without calling a function if
 * it fails), unless it's a device or public route, which has no authorizer; build a payload 2.0 event; POST it to the Runtime Interface Emulator of the route's function; and map the
 * result back to an HTTP response.
 */
import { randomUUID } from 'node:crypto';
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import { createRemoteJWKSet } from 'jose';
import { routeMatcher } from '@dartsy/shared/routes';
import { PUBLIC_ROUTE_KEYS, ROUTE_KEYS as LEAGUE_ROUTE_KEYS } from '../../league-service/src/routes';
import { DEVICE_ROUTE_KEYS, PUBLIC_ROUTE_KEYS as PUBLIC_TOURNAMENT_ROUTE_KEYS, ROUTE_KEYS as TOURNAMENT_ROUTE_KEYS } from '../../tournament-service/src/routes';
import { ROUTE_KEYS } from '../src/routes';
import { type AuthorizerSettings, authorize, issuerFor } from './jwt-authorizer';
import { oneAtATime } from './one-at-a-time';
import {
  type Authorization,
  type CorsSettings,
  type IncomingRequest,
  type OutgoingResponse,
  fromInvokeResult,
  internalServerError,
  isPreflight,
  jsonResponse,
  preflightResponse,
  splitUrl,
  toEvent,
  withCors,
} from './to-event';

/*
 * The functions, each with its routes. The RIE runs one invocation at a time: a second, concurrent one fails with
 * "ReserveFailed: AlreadyReserved" and crashes the emulator (the container exits). In AWS, Lambda would run it in another
 * instance. The UI sends requests in parallel (GET /user/me and a match restore on page load), so each function's
 * invocations are queued here and sent one by one, as to a function with one instance.
 */
const functions = [
  { url: requiredEnv('FUNCTION_URL'), matchRoute: routeMatcher<string>(ROUTE_KEYS), invokeSerially: oneAtATime() },
  {
    url: requiredEnv('TOURNAMENT_FUNCTION_URL'),
    matchRoute: routeMatcher<string>([...TOURNAMENT_ROUTE_KEYS, ...DEVICE_ROUTE_KEYS, ...PUBLIC_TOURNAMENT_ROUTE_KEYS]),
    invokeSerially: oneAtATime(),
  },
  {
    url: requiredEnv('LEAGUE_FUNCTION_URL'),
    matchRoute: routeMatcher<string>([...LEAGUE_ROUTE_KEYS, ...PUBLIC_ROUTE_KEYS]),
    invokeSerially: oneAtATime(),
  },
];
/** Routes without the JWT authorizer: a device's function checks its credential, and a public one needs none. */
const openRoutes = new Set<string>([...DEVICE_ROUTE_KEYS, ...PUBLIC_ROUTE_KEYS, ...PUBLIC_TOURNAMENT_ROUTE_KEYS]);
const region = process.env.AWS_REGION || 'eu-west-2';
const port = Number(process.env.PORT || '8080');

const authorizer: AuthorizerSettings = {
  issuer: issuerFor(region, requiredEnv('COGNITO_USER_POOL_ID')),
  audience: [requiredEnv('COGNITO_APP_CLIENT_ID')],
};
// Fetched on first use and cached; refetched when a token names a key ID it hasn't seen. The dev user pool's keys, unless
// JWKS_URL names others: the full-stack browser tests' stand-in for Cognito (docker-compose.e2e.yaml), whose tokens
// name the same issuer.
const jwksUrl = process.env.JWKS_URL || `${authorizer.issuer}/.well-known/jwks.json`;
const keys = createRemoteJWKSet(new URL(jwksUrl));

const cors: CorsSettings = {
  allowedOrigin: requiredEnv('CORS_ALLOWED_ORIGIN'),
  allowedMethods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['authorization', 'content-type'],
};

/** Beyond the function's own 10-second timeout, so the RIE reports a timeout before we give up. */
const INVOKE_TIMEOUT_MS = 15_000;

const server = createServer((req, res) => {
  handle(req, res).catch((error) => {
    log('error', `Unhandled: ${describe(error)}`);
    if (!res.headersSent) {
      send(res, internalServerError());
    }
  });
});

server.listen(port, () =>
  log(
    'info',
    `HTTP API emulator on :${port} -> ${functions.map(({ url }) => url).join(', ')} (issuer ${authorizer.issuer}, keys ${jwksUrl})`,
  ),
);

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const started = Date.now();
  const request: IncomingRequest = {
    method: req.method ?? 'GET',
    url: req.url ?? '/',
    headers: req.headers,
    body: await readBody(req),
    sourceIp: req.socket.remoteAddress ?? '127.0.0.1',
  };

  const response = await respond(request);
  send(res, response);
  log('info', `${request.method} ${request.url} -> ${response.statusCode} (${Date.now() - started} ms)`);
}

async function respond(request: IncomingRequest): Promise<OutgoingResponse> {
  if (isPreflight(request.method, request.headers)) {
    return preflightResponse(request.headers, cors);
  }

  // API Gateway matches the route before running the route's authorizer, so an unknown path is a 404 even without a token.
  const target = findTarget(request.method, splitUrl(request.url).rawPath);
  if (target === undefined) {
    return withCors(jsonResponse(404, { message: 'Not Found' }), request.headers, cors);
  }

  let authorization: Authorization | undefined;
  if (!openRoutes.has(target.route.routeKey)) {
    const header = request.headers.authorization;
    const result = await authorize(Array.isArray(header) ? header[0] : header, keys, authorizer);
    if (!result.ok) {
      log('info', `Unauthorized ${request.method} ${request.url}: ${result.reason}`);
      return withCors(jsonResponse(401, { message: 'Unauthorized' }, { 'www-authenticate': 'Bearer' }), request.headers, cors);
    }
    authorization = { claims: result.claims, scopes: result.scopes };
  }

  const requestId = randomUUID();
  const event = toEvent(request, authorization, requestId, new Date(), target.route);

  let status: number;
  let body: string;
  try {
    ({ status, body } = await target.invokeSerially(async () => {
      const invoked = await fetch(target.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(event),
        signal: AbortSignal.timeout(INVOKE_TIMEOUT_MS),
      });
      return { status: invoked.status, body: await invoked.text() };
    }));
  } catch (error) {
    log('error', `Invoke failed for ${requestId}: ${describe(error)}`);
    return withCors(internalServerError(), request.headers, cors);
  }

  const outcome = fromInvokeResult(status, body);
  if (outcome.kind === 'function-error') {
    log('error', `Function error for ${requestId}: ${outcome.reason}`);
    return withCors(internalServerError(), request.headers, cors);
  }
  return withCors(outcome.response, request.headers, cors);
}

/** The function whose route the request matches, and the route. */
function findTarget(method: string, rawPath: string) {
  for (const { url, matchRoute, invokeSerially } of functions) {
    const route = matchRoute(method, rawPath);
    if (route !== undefined) {
      return { url, invokeSerially, route };
    }
  }
  return undefined;
}

function send(res: ServerResponse, response: OutgoingResponse): void {
  res.statusCode = response.statusCode;
  for (const [name, value] of Object.entries(response.headers)) {
    res.setHeader(name, value);
  }
  if (response.cookies.length > 0) {
    res.setHeader('set-cookie', response.cookies);
  }
  res.setHeader('content-length', response.body.length);
  res.end(response.body);
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} must be set`);
  }
  return value;
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    const cause = error.cause instanceof Error ? ` (${error.cause.message})` : '';
    return `${error.name}: ${error.message}${cause}`;
  }
  return String(error);
}

function log(level: 'info' | 'warn' | 'error', message: string): void {
  console.log(JSON.stringify({ level, time: new Date().toISOString(), service: 'match-engine-gateway', message }));
}
