import { randomInt } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { type ApiRequest, type RouteHandler, createApiHandler, parseBody } from '@dartsy/shared/api-handler';
import { type HttpResponse, empty, json } from '@dartsy/shared/http';
import { loadConfig, logger } from './config';
import { type CreatorNames, DynamoDbCreatorNames } from './creator-names';
import type { RouteKey } from './routes';
import {
  BoardCountRequestSchema,
  CreateTournamentRequestSchema,
  DrawRequestSchema,
  EditTournamentRequestSchema,
  MoveMatchRequestSchema,
  RecordResultRequestSchema,
  RenamePlayerRequestSchema,
  TournamentService,
} from './tournament';
import { DynamoDbTournamentRepository } from './tournament-repository';

/*
 * Lambda entry point for tournaments and venues, behind the same API Gateway HTTP API as match-engine (payload format
 * 2.0), with one route per endpoint (routes.ts) and a JWT authorizer on each. The table below is every route this
 * service answers; shared's createApiHandler does the rest (caller, route matching, errors, the request log line).
 */

export interface Services {
  tournamentService: TournamentService;
  creatorNames: CreatorNames;
}

/** One function per route key: the Record type makes TypeScript require exactly the keys in routes.ts. */
const routes: Record<RouteKey, RouteHandler<Services>> = {
  'POST /tournaments': createTournament,
  'GET /tournaments': listTournaments,
  'GET /tournaments/{tournamentId}': getTournament,
  'PUT /tournaments/{tournamentId}': editTournament,
  'POST /tournaments/{tournamentId}/draw': drawTournament,
  'PUT /tournaments/{tournamentId}/matches/{matchIndex}': recordTournamentResult,
  'PUT /tournaments/{tournamentId}/matches/{matchIndex}/schedule': moveTournamentMatch,
  'PUT /tournaments/{tournamentId}/boards': setTournamentBoards,
  'PUT /tournaments/{tournamentId}/players/{line}': renameTournamentPlayer,
  'DELETE /tournaments/{tournamentId}': deleteTournament,
  'GET /venues': listVenues,
  'GET /venues/{venueKey}/tournaments': listVenueTournaments,
};

/**
 * Stores a tournament, not drawn yet (spec: tournament-board-scoring, D28). The creator's name is their profile's,
 * copied in so a viewer never reads another player's user item.
 */
async function createTournament({ event, caller }: ApiRequest, { tournamentService, creatorNames }: Services): Promise<HttpResponse> {
  const request = parseBody(event, CreateTournamentRequestSchema);
  const creatorName = await creatorNames.findName(caller.subject);
  return json(201, await tournamentService.create(caller.subject, creatorName ?? UNNAMED_CREATOR, request));
}

/** Shown as "Run by ..." for a creator with no name in their profile. */
export const UNNAMED_CREATOR = 'A Dartsy player';

/** One tab of the list: ?tab=live, upcoming or results (D32). ?cursor= is the previous page's. */
async function listTournaments({ event }: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  return json(200, await tournamentService.list(event.queryStringParameters?.tab, event.queryStringParameters?.cursor));
}

async function getTournament({ caller, params }: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  const tournamentId = params.tournamentId!;
  return json(200, await tournamentService.find(tournamentId, caller.subject));
}

/** Changes the date, time and players, before the draw (D30). */
async function editTournament({ event, caller, params }: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, EditTournamentRequestSchema);
  return json(200, await tournamentService.edit(params.tournamentId!, caller.subject, request));
}

/** Makes the draw, once (D28). */
async function drawTournament({ event, caller, params }: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, DrawRequestSchema);
  return json(200, await tournamentService.draw(params.tournamentId!, caller.subject, request));
}

async function recordTournamentResult(
  { event, caller, params }: ApiRequest,
  { tournamentService }: Services,
): Promise<HttpResponse> {
  const tournamentId = params.tournamentId!;
  const request = parseBody(event, RecordResultRequestSchema);
  return json(200, await tournamentService.recordResult(tournamentId, params.matchIndex!, caller.subject, request));
}

/** Holds, releases, moves or abandons a match of a tournament scored on boards (tournament-board-scoring, D5). */
async function moveTournamentMatch(
  { event, caller, params }: ApiRequest,
  { tournamentService }: Services,
): Promise<HttpResponse> {
  const request = parseBody(event, MoveMatchRequestSchema);
  return json(200, await tournamentService.moveMatch(params.tournamentId!, params.matchIndex!, caller.subject, request));
}

async function setTournamentBoards({ event, caller, params }: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, BoardCountRequestSchema);
  return json(200, await tournamentService.setBoardCount(params.tournamentId!, caller.subject, request));
}

async function renameTournamentPlayer(
  { event, caller, params }: ApiRequest,
  { tournamentService }: Services,
): Promise<HttpResponse> {
  const tournamentId = params.tournamentId!;
  const request = parseBody(event, RenamePlayerRequestSchema);
  return json(200, await tournamentService.renamePlayer(tournamentId, params.line!, caller.subject, request));
}

async function deleteTournament({ caller, params }: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  const tournamentId = params.tournamentId!;
  await tournamentService.delete(tournamentId, caller.subject);
  return empty(204);
}

/** Every venue, for the create screen's suggestions and the list's venue search, both matched in the browser (D24, D27). */
async function listVenues(_: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  return json(200, { venues: await tournamentService.venues() });
}

async function listVenueTournaments({ event, params }: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  return json(200, await tournamentService.listByVenue(params.venueKey!, event.queryStringParameters?.cursor));
}

/** Creates a handler over the given services. Tests pass services built on fakes; Lambda uses the ones below. */
export function createHandler(services: Services) {
  return createApiHandler(routes, services, logger);
}

// Created once per execution environment, so warm invocations reuse the client and its connections. Its endpoint, region
// and credentials come from the standard AWS environment (AWS_ENDPOINT_URL_DYNAMODB locally).
const config = loadConfig();
const documentClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

export const handler = createHandler({
  tournamentService: new TournamentService(
    new DynamoDbTournamentRepository(documentClient, {
      tournaments: config.tournamentsTableName,
      venues: config.venuesTableName,
      scoring: config.tournamentScoringTableName,
    }),
    randomInt,
  ),
  creatorNames: new DynamoDbCreatorNames(documentClient, config.usersTableName),
});
