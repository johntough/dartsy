import { randomInt } from 'node:crypto';
import { SQSClient } from '@aws-sdk/client-sqs';
import type { APIGatewayProxyEventV2WithJWTAuthorizer, Context } from 'aws-lambda';
import type { z } from 'zod';
import { type Caller, callerOf } from './caller';
import { CognitoUserInfoClient } from './cognito-user-info';
import { loadConfig, logger } from './config';
import { type HttpResponse, HttpError, badRequest, empty, errorResponse, json, notFound, text } from './http';
import { SqsMatchCompletionPublisher } from './match-completion-publisher';
import { MatchHistoryService } from './match-history';
import { DynamoDbMatchHistoryRepository } from './match-history-repository';
import { DynamoDbMatchRepository } from './match-repository';
import { MatchService } from './match-service';
import { MatchConfigRequestSchema, MatchStateSchema, ProfileUpdateSchema } from './match-state';
import { RoundTheBoardRequestSchema, RoundTheBoardService } from './round-the-board';
import { RoundTheBoardHistoryService } from './round-the-board-history';
import { DynamoDbRoundTheBoardHistoryRepository } from './round-the-board-history-repository';
import { SqsRoundTheBoardPublisher } from './round-the-board-publisher';
import { type RouteKey, matchRoute } from './routes';
import {
  CreateTournamentRequestSchema,
  RecordResultRequestSchema,
  RenamePlayerRequestSchema,
  TournamentService,
} from './tournament';
import { DynamoDbTournamentRepository } from './tournament-repository';
import { DynamoDbUserRepository, createDocumentClient } from './user-repository';
import { UserService } from './user-service';

/*
 * Lambda entry point behind an API Gateway HTTP API (payload format 2.0) with one route per endpoint (routes.ts) and a
 * JWT authorizer on each (D3, D4). The handler maps each route to its function: the table below is the whole API.
 *
 * Every request needs a caller (see caller.ts), checked before routing, as the authorizer does in AWS. CORS preflights
 * and unknown paths are answered by the HTTP API itself and never reach the function.
 */

export type Event = APIGatewayProxyEventV2WithJWTAuthorizer;

export interface Services {
  matchService: MatchService;
  userService: UserService;
  matchHistoryService: MatchHistoryService;
  roundTheBoardService: RoundTheBoardService;
  roundTheBoardHistoryService: RoundTheBoardHistoryService;
  tournamentService: TournamentService;
}

interface Request {
  event: Event;
  caller: Caller;
  /** The route's path parameters by name, URL-decoded. */
  params: Record<string, string>;
}

type Handle = (request: Request, services: Services) => Promise<HttpResponse>;

/**
 * One function per route key: the Record type makes TypeScript require exactly the keys in routes.ts. The route is
 * matched from the method and rawPath (not the event's routeKey), so the handler behaves the same whichever routes are
 * in front of it. Anything that matches no route is a 404.
 */
const routes: Record<RouteKey, Handle> = {
  'POST /match/local/configure': configureMatch,
  'PUT /match/local/{matchId}/updateState': updateMatchState,
  'GET /match/restore/{matchId}': restoreMatch,
  'GET /user/me': getMe,
  'PUT /user/me': registerMe,
  'PUT /user/me/profile': updateProfile,
  'GET /user/me/lifetimeStats': getLifetimeStats,
  'GET /user/me/matches': listMatchHistory,
  'GET /user/me/matches/{matchId}': getMatchHistory,
  'POST /practice/roundTheBoard': completeRoundTheBoard,
  'GET /practice/roundTheBoard/history': listRoundTheBoardHistory,
  'POST /tournaments': createTournament,
  'GET /tournaments': listTournaments,
  'GET /tournaments/{tournamentId}': getTournament,
  'PUT /tournaments/{tournamentId}/matches/{matchIndex}': recordTournamentResult,
  'PUT /tournaments/{tournamentId}/players/{line}': renameTournamentPlayer,
  'DELETE /tournaments/{tournamentId}': deleteTournament,
  'GET /venues': listVenues,
  'GET /venues/{venueKey}/tournaments': listVenueTournaments,
};

async function configureMatch({ event, caller }: Request, { matchService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, MatchConfigRequestSchema);
  const matchId = await matchService.configure(caller.subject, request);
  // The bare ID as text: the UI reads it with response.text().
  return text(201, matchId);
}

async function updateMatchState({ event, caller, params }: Request, { matchService }: Services): Promise<HttpResponse> {
  const matchId = params.matchId!;
  await matchService.updateState(matchId, caller.subject, parseBody(event, MatchStateSchema));
  return empty(204);
}

async function restoreMatch({ caller, params }: Request, { matchService }: Services): Promise<HttpResponse> {
  const matchId = params.matchId!;
  return json(200, await matchService.restore(matchId, caller.subject));
}

/** Read only: 404 if the caller hasn't registered yet (the UI then calls PUT). */
async function getMe({ caller }: Request, { userService }: Services): Promise<HttpResponse> {
  const user = await userService.findUser(caller.subject);
  if (user === undefined) {
    throw notFound(`User ${caller.subject} is not registered`);
  }
  return json(200, user);
}

/** Registers the caller on first sign-in. Idempotent: returns the existing user if there is one. */
async function registerMe({ caller }: Request, { userService }: Services): Promise<HttpResponse> {
  return json(200, await userService.findOrRegister(caller.subject, caller.accessToken));
}

async function updateProfile({ event, caller }: Request, { userService }: Services): Promise<HttpResponse> {
  await userService.updateProfile(caller.subject, parseBody(event, ProfileUpdateSchema));
  return empty(204);
}

async function getLifetimeStats({ caller }: Request, { userService }: Services): Promise<HttpResponse> {
  return json(200, await userService.getLifetimeStats(caller.subject));
}

/** A page of the caller's completed matches, newest first. ?cursor= is the previous page's nextCursor. */
async function listMatchHistory({ event, caller }: Request, { matchHistoryService }: Services): Promise<HttpResponse> {
  return json(200, await matchHistoryService.list(caller.subject, event.queryStringParameters?.cursor));
}

/** One of the caller's completed matches, with every leg. */
async function getMatchHistory({ caller, params }: Request, { matchHistoryService }: Services): Promise<HttpResponse> {
  const matchId = params.matchId!;
  return json(200, await matchHistoryService.find(caller.subject, matchId));
}

/** A finished Round the Board game, for the caller's history. 202: it's stored once match-completion has it. */
async function completeRoundTheBoard({ event, caller }: Request, { roundTheBoardService }: Services): Promise<HttpResponse> {
  await roundTheBoardService.complete(caller.subject, parseBody(event, RoundTheBoardRequestSchema));
  return empty(202);
}

/** A page of the caller's finished Round the Board games, newest first. ?cursor= is the previous page's nextCursor. */
async function listRoundTheBoardHistory(
  { event, caller }: Request,
  { roundTheBoardHistoryService }: Services,
): Promise<HttpResponse> {
  return json(200, await roundTheBoardHistoryService.list(caller.subject, event.queryStringParameters?.cursor));
}

/**
 * Makes the draw and stores the tournament (spec: tournaments). The creator's name is their profile's, copied in so a
 * viewer never reads another player's user item.
 */
async function createTournament({ event, caller }: Request, { tournamentService, userService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, CreateTournamentRequestSchema);
  const creator = await userService.findUser(caller.subject);
  return json(201, await tournamentService.create(caller.subject, creator?.name ?? UNNAMED_CREATOR, request));
}

/** Shown as "Run by ..." for a creator with no name in their profile. */
export const UNNAMED_CREATOR = 'A Dartsy player';

/** Every tournament newest first. ?cursor= is the previous page's. */
async function listTournaments({ event }: Request, { tournamentService }: Services): Promise<HttpResponse> {
  return json(200, await tournamentService.list(event.queryStringParameters?.cursor));
}

async function getTournament({ caller, params }: Request, { tournamentService }: Services): Promise<HttpResponse> {
  const tournamentId = params.tournamentId!;
  return json(200, await tournamentService.find(tournamentId, caller.subject));
}

async function recordTournamentResult(
  { event, caller, params }: Request,
  { tournamentService }: Services,
): Promise<HttpResponse> {
  const tournamentId = params.tournamentId!;
  const request = parseBody(event, RecordResultRequestSchema);
  return json(200, await tournamentService.recordResult(tournamentId, params.matchIndex!, caller.subject, request));
}

async function renameTournamentPlayer(
  { event, caller, params }: Request,
  { tournamentService }: Services,
): Promise<HttpResponse> {
  const tournamentId = params.tournamentId!;
  const request = parseBody(event, RenamePlayerRequestSchema);
  return json(200, await tournamentService.renamePlayer(tournamentId, params.line!, caller.subject, request));
}

async function deleteTournament({ caller, params }: Request, { tournamentService }: Services): Promise<HttpResponse> {
  const tournamentId = params.tournamentId!;
  await tournamentService.delete(tournamentId, caller.subject);
  return empty(204);
}

/** Every venue, for the create screen's suggestions and the list's venue search, both matched in the browser (D24, D27). */
async function listVenues(_: Request, { tournamentService }: Services): Promise<HttpResponse> {
  return json(200, { venues: await tournamentService.venues() });
}

async function listVenueTournaments({ event, params }: Request, { tournamentService }: Services): Promise<HttpResponse> {
  return json(200, await tournamentService.listByVenue(params.venueKey!, event.queryStringParameters?.cursor));
}

/** Creates a handler over the given services. Tests pass services built on fakes; Lambda uses the ones below. */
export function createHandler(services: Services) {
  return async (event: Event, context?: Context): Promise<HttpResponse> => {
    if (context !== undefined) {
      logger.addContext(context);
    }
    const method = event.requestContext.http.method;
    const path = event.rawPath;
    const started = Date.now();
    // Keys on every line of this request, removed after it so the next invocation starts clean.
    const keys = ['subject', 'route'];

    let response: HttpResponse;
    try {
      const caller = callerOf(event);
      logger.appendKeys({ subject: caller.subject });

      const route = matchRoute(method, path);
      if (route === undefined) {
        throw notFound(`No route for ${method} ${path}`);
      }
      logger.appendKeys({ route: route.routeKey });
      const params = Object.fromEntries(
        Object.entries(route.params).map(([name, value]) => [name, decodePathSegment(value)]),
      );
      logger.appendKeys(params);
      keys.push(...Object.keys(params));
      response = await routes[route.routeKey]({ event, caller, params }, services);
    } catch (error) {
      response = toErrorResponse(error, method, path);
    }
    // One line per request, for the dashboards: requests, errors and latency by route.
    logger.info('Request handled', {
      event: 'request',
      method,
      statusCode: response.statusCode,
      durationMs: Date.now() - started,
    });
    logger.removeKeys(keys);
    return response;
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
const sqs = new SQSClient({});

export const handler = createHandler({
  matchService: new MatchService(
    new DynamoDbMatchRepository(documentClient, config.matchesTableName),
    new SqsMatchCompletionPublisher(sqs, config.matchCompletionQueueUrl),
  ),
  userService: new UserService(
    new DynamoDbUserRepository(documentClient, config.usersTableName),
    new CognitoUserInfoClient(config.userInfoUrl),
  ),
  matchHistoryService: new MatchHistoryService(
    new DynamoDbMatchHistoryRepository(documentClient, config.matchHistoryTableName),
  ),
  roundTheBoardService: new RoundTheBoardService(new SqsRoundTheBoardPublisher(sqs, config.roundTheBoardQueueUrl)),
  roundTheBoardHistoryService: new RoundTheBoardHistoryService(
    new DynamoDbRoundTheBoardHistoryRepository(documentClient, config.roundTheBoardHistoryTableName),
  ),
  tournamentService: new TournamentService(
    new DynamoDbTournamentRepository(documentClient, config.tournamentsTableName, config.venuesTableName),
    randomInt,
  ),
});
