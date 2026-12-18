import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import { type RouteMatch, routeMatcher } from '../src/routes';

export interface EventOptions {
  /** The caller's sub; null for an event with no authorizer context at all. Default "alice". */
  subject?: string | null;
  /** Extra or replacement claims. */
  claims?: Record<string, string | number | boolean | string[]>;
  /** The raw access token in the Authorization header; null for none. Default "token-<subject>". */
  token?: string | null;
  /** The whole Authorization header, instead of a bearer token: a device's, which no authorizer has checked. */
  authorization?: string;
  body?: unknown;
  /** Send body as-is (a string), base64-encoded. */
  base64?: boolean;
  /** Query string parameters, as API Gateway passes them (decoded). */
  query?: Record<string, string>;
}

export type ApiEventFactory = (
  method: string,
  path: string,
  options?: EventOptions,
) => APIGatewayProxyEventV2WithJWTAuthorizer;

/**
 * Makes payload format 2.0 events for a service's routes, as the HTTP API sends after a route's JWT authorizer passes.
 * For a path that matches no route (which API Gateway would answer itself), routeKey is "$default" and there are no
 * pathParameters: the handler must still answer 404.
 */
export function apiEvents(routeKeys: readonly string[]): ApiEventFactory {
  const matchRoute = routeMatcher(routeKeys);
  return (method, path, options = {}) => apiEvent(matchRoute(method, path), method, path, options);
}

function apiEvent(
  route: RouteMatch | undefined,
  method: string,
  path: string,
  options: EventOptions,
): APIGatewayProxyEventV2WithJWTAuthorizer {
  const subject = options.subject === undefined ? 'alice' : options.subject;
  const token = options.token === undefined ? `token-${subject}` : options.token;
  const rawBody =
    options.body === undefined ? undefined : typeof options.body === 'string' ? options.body : JSON.stringify(options.body);

  const routeKey = route?.routeKey ?? '$default';
  const pathParameters = route === undefined ? {} : route.params;

  const event = {
    version: '2.0',
    routeKey,
    rawPath: path,
    rawQueryString: options.query === undefined ? '' : new URLSearchParams(options.query).toString(),
    ...(options.query !== undefined && { queryStringParameters: options.query }),
    headers: {
      ...(token !== null && { authorization: `Bearer ${token}` }),
      ...(options.authorization !== undefined && { authorization: options.authorization }),
      ...(rawBody !== undefined && { 'content-type': 'application/json' }),
    },
    requestContext: {
      accountId: '000000000000',
      apiId: 'local',
      domainName: 'localhost',
      domainPrefix: 'localhost',
      http: { method, path, protocol: 'HTTP/1.1', sourceIp: '127.0.0.1', userAgent: 'vitest' },
      requestId: 'request-1',
      routeKey,
      stage: '$default',
      time: '05/Dec/2026:12:00:00 +0000',
      timeEpoch: 1796472000000,
      ...(subject !== null && {
        authorizer: {
          principalId: '',
          integrationLatency: 0,
          jwt: {
            claims: { sub: subject, token_use: 'access', client_id: 'test-client', ...options.claims },
            scopes: ['openid'],
          },
        },
      }),
    },
    ...(Object.keys(pathParameters).length > 0 && { pathParameters }),
    isBase64Encoded: options.base64 === true,
    ...(rawBody !== undefined && { body: options.base64 ? Buffer.from(rawBody).toString('base64') : rawBody }),
  };
  return event as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}
