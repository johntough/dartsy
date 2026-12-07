import { SQSClient } from '@aws-sdk/client-sqs';
import type { APIGatewayProxyEventV2WithJWTAuthorizer, Context } from 'aws-lambda';
import type { z } from 'zod';
import { type Caller, callerOf } from './caller';
import { CognitoUserInfoClient, userInfoUrl } from './cognito-user-info';
import { loadConfig, logger } from './config';
import { type HttpResponse, HttpError, badRequest, empty, errorResponse, json, notFound, text } from './http';
import { SqsMatchCompletionPublisher } from './match-completion-publisher';
import { DynamoDbMatchRepository } from './match-repository';
import { MatchService } from './match-service';
import { MatchConfigRequestSchema, MatchStateSchema, ProfileUpdateSchema } from './match-state';
import { DynamoDbUserRepository, createDocumentClient } from './user-repository';
import { UserService } from './user-service';

/*
 * Lambda entry point behind an API Gateway HTTP API (payload format 2.0) with one route, ANY /{proxy+}, and a JWT
 * authorizer (D3, D4). The handler does the routing: the table below is the whole API.
 *
 * Every request needs a caller (see caller.ts), checked before routing, as the authorizer does in AWS. CORS preflights
 * are answered by the HTTP API itself and never reach the function.
 */

export type Event = APIGatewayProxyEventV2WithJWTAuthorizer;

export interface Services {
  matchService: MatchService;
  userService: UserService;
}

interface Request {
  event: Event;
  caller: Caller;
  /** The path's captured segments, URL-decoded. */
  params: string[];
}

interface Route {
  method: 'GET' | 'POST' | 'PUT';
  path: RegExp;
  name: string;
  handle: (request: Request, services: Services) => Promise<HttpResponse>;
}

/** Path parameters are captured by regex: the {proxy+} route doesn't name them. Anything else is a 404. */
const routes: Route[] = [
  { method: 'POST', path: /^\/match\/local\/configure$/, name: 'POST /match/local/configure', handle: configureMatch },
  { method: 'PUT', path: /^\/match\/local\/([^/]+)\/updateState$/, name: 'PUT /match/local/{matchId}/updateState', handle: updateMatchState },
  { method: 'GET', path: /^\/match\/restore\/([^/]+)$/, name: 'GET /match/restore/{matchId}', handle: restoreMatch },
  { method: 'GET', path: /^\/user\/me$/, name: 'GET /user/me', handle: getMe },
  { method: 'PUT', path: /^\/user\/me$/, name: 'PUT /user/me', handle: registerMe },
  { method: 'PUT', path: /^\/user\/me\/profile$/, name: 'PUT /user/me/profile', handle: updateProfile },
  { method: 'GET', path: /^\/user\/me\/lifetimeStats$/, name: 'GET /user/me/lifetimeStats', handle: getLifetimeStats },
];

async function configureMatch({ event, caller }: Request, { matchService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, MatchConfigRequestSchema);
  logger.info(`POST match/local/configure called by user ${request.initiatorUserName}`);
  const matchId = await matchService.configure(caller.subject, request);
  // The bare ID as text: the UI reads it with response.text().
  return text(201, matchId);
}

async function updateMatchState({ event, caller, params }: Request, { matchService }: Services): Promise<HttpResponse> {
  const matchId = params[0]!;
  logger.info(`PUT match/local/${matchId}/updateState called`, { matchId });
  await matchService.updateState(matchId, caller.subject, parseBody(event, MatchStateSchema));
  return empty(204);
}

async function restoreMatch({ caller, params }: Request, { matchService }: Services): Promise<HttpResponse> {
  const matchId = params[0]!;
  logger.info(`GET match/restore/${matchId} called`, { matchId });
  return json(200, await matchService.restore(matchId, caller.subject));
}

/** Read only: 404 if the caller hasn't registered yet (the UI then calls PUT). */
async function getMe({ caller }: Request, { userService }: Services): Promise<HttpResponse> {
  logger.info('GET user/me called');
  const user = await userService.findUser(caller.subject);
  if (user === undefined) {
    throw notFound(`User ${caller.subject} is not registered`);
  }
  return json(200, user);
}

/** Registers the caller on first sign-in. Idempotent: returns the existing user if there is one. */
async function registerMe({ caller }: Request, { userService }: Services): Promise<HttpResponse> {
  logger.info('PUT user/me called');
  return json(200, await userService.findOrRegister(caller.subject, caller.accessToken));
}

async function updateProfile({ event, caller }: Request, { userService }: Services): Promise<HttpResponse> {
  logger.info('PUT user/me/profile called');
  await userService.updateProfile(caller.subject, parseBody(event, ProfileUpdateSchema));
  return empty(204);
}

async function getLifetimeStats({ caller }: Request, { userService }: Services): Promise<HttpResponse> {
  logger.info('GET user/me/lifetimeStats called');
  return json(200, await userService.getLifetimeStats(caller.subject));
}

/** Creates a handler over the given services. Tests pass services built on fakes; Lambda uses the ones below. */
export function createHandler(services: Services) {
  return async (event: Event, context?: Context): Promise<HttpResponse> => {
    if (context !== undefined) {
      logger.addContext(context);
    }
    const method = event.requestContext.http.method;
    const path = event.rawPath;

    try {
      const caller = callerOf(event);
      logger.appendKeys({ subject: caller.subject });

      for (const route of routes) {
        const match = route.method === method ? route.path.exec(path) : null;
        if (match !== null) {
          logger.appendKeys({ route: route.name });
          return await route.handle({ event, caller, params: match.slice(1).map(decodePathSegment) }, services);
        }
      }
      throw notFound(`No route for ${method} ${path}`);
    } catch (error) {
      return toErrorResponse(error, method, path);
    } finally {
      logger.removeKeys(['subject', 'route']);
    }
  };
}

/** Status codes as before (D10). The body names only the status: the detail is logged, not returned. */
function toErrorResponse(error: unknown, method: string, path: string): HttpResponse {
  if (error instanceof HttpError) {
    logger.warn(`${method} ${path}: ${error.statusCode} ${error.message}`, { statusCode: error.statusCode });
    return errorResponse(error.statusCode, REASONS[error.statusCode]);
  }
  logger.error(`${method} ${path} failed`, { error });
  return errorResponse(500, 'Internal Server Error');
}

const REASONS = { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict' } as const;

/** The JSON body, validated: a missing, malformed or invalid body is a 400. */
function parseBody<T extends z.ZodType>(event: Event, schema: T): z.infer<T> {
  if (event.body === undefined || event.body === null || event.body === '') {
    throw badRequest('Required request body is missing');
  }
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    throw badRequest('Request body is not JSON', { cause: error });
  }

  const result = schema.safeParse(value);
  if (!result.success) {
    throw badRequest(`Invalid request body: ${result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  }
  return result.data;
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch (error) {
    throw badRequest(`Malformed path segment: ${segment}`, { cause: error });
  }
}

// Created once per execution environment, so warm invocations reuse the clients and their connections.
const config = loadConfig();
const documentClient = createDocumentClient();

export const handler = createHandler({
  matchService: new MatchService(
    new DynamoDbMatchRepository(documentClient, config.matchesTableName),
    new SqsMatchCompletionPublisher(new SQSClient({}), config.matchCompletionQueueUrl),
  ),
  userService: new UserService(
    new DynamoDbUserRepository(documentClient, config.usersTableName),
    new CognitoUserInfoClient(userInfoUrl(config.cognitoDomain)),
  ),
});
