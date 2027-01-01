import { randomInt } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { fromEnv } from '@aws-sdk/credential-provider-env';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import { type ApiRequest, type DeviceRouteHandler, type RouteHandler, createApiHandler, parseBody } from '@dartsy/shared/api-handler';
import { type CreatorNames, DynamoDbCreatorNames, UNNAMED_CREATOR } from '@dartsy/shared/creator-names';
import { type HttpResponse, empty, json } from '@dartsy/shared/http';
import { MatchStateSchema } from '@dartsy/shared/match-state';
import { setTimeout as wait } from 'node:timers/promises';
import { AdministratorService, InvitationRequestSchema } from './administrator-service';
import { livePublisherOf } from './appsync-publisher';
import { VisitsRequestSchema } from './board-live';
import { DynamoDbBoardRepository } from './board-repository';
import { BoardService, PairRequestSchema, StartMatchRequestSchema } from './board-service';
import { loadConfig, logger } from './config';
import { notifierOf } from './email-publisher';
import {
  AddPlayersRequestSchema,
  ConfirmRequestSchema,
  RegisterRequestSchema,
  RegistrationService,
  RegistrationSettingsRequestSchema,
  RemoveAddedPlayerRequestSchema,
} from './registration-service';
import type { DeviceRouteKey, PublicRouteKey, RouteKey } from './routes';
import {
  BoardCountRequestSchema,
  CheckCodeRequestSchema,
  CreateTournamentRequestSchema,
  DrawRequestSchema,
  EditTournamentRequestSchema,
  MoveMatchRequestSchema,
  RecordResultRequestSchema,
  ChooseMarkerRequestSchema,
  RecordBullRequestSchema,
  RemovePlayerRequestSchema,
  RenamePlayerRequestSchema,
  TournamentService,
  VisibilityRequestSchema,
} from './tournament';
import { DynamoDbTournamentRepository } from './tournament-repository';
import { LiveMatchService } from './tournament-live';
import { TournamentStatsService } from './tournament-stats';

/*
 * Lambda entry point for tournaments and venues, behind the same API Gateway HTTP API as match-engine (payload format
 * 2.0), with one route per endpoint (routes.ts). The tables below are every route this service answers: the first has a
 * JWT authorizer on each, the second is for the devices that score boards, which aren't signed in, and the third is for
 * anyone at all. shared's createApiHandler does the rest (caller, route matching, errors, the request log line).
 */

export interface Services {
  tournamentService: TournamentService;
  administratorService: AdministratorService;
  registrationService: RegistrationService;
  boardService: BoardService;
  statsService: TournamentStatsService;
  liveService: LiveMatchService;
  creatorNames: CreatorNames;
}

/** One function per route key: the Record type makes TypeScript require exactly the keys in routes.ts. */
const routes: Record<RouteKey, RouteHandler<Services>> = {
  'POST /tournaments': createTournament,
  'POST /tournaments/forgetMe': forgetMe,
  'POST /tournament-codes/check': checkCode,
  'GET /tournaments': listTournaments,
  'GET /tournaments/{tournamentId}': getTournament,
  'PUT /tournaments/{tournamentId}': editTournament,
  'POST /tournaments/{tournamentId}/draw': drawTournament,
  'PUT /tournaments/{tournamentId}/matches/{matchIndex}': recordTournamentResult,
  'PUT /tournaments/{tournamentId}/matches/{matchIndex}/schedule': moveTournamentMatch,
  'PUT /tournaments/{tournamentId}/matches/{matchIndex}/marker': chooseMatchMarker,
  'PUT /tournaments/{tournamentId}/groups/{group}/bull': recordGroupBull,
  'PUT /tournaments/{tournamentId}/boards': setTournamentBoards,
  'PUT /tournaments/{tournamentId}/visibility': setTournamentVisibility,
  'POST /tournaments/{tournamentId}/boards/{board}/pairing': offerBoardPairing,
  'DELETE /tournaments/{tournamentId}/boards/{board}/pairing': unpairBoard,
  'GET /tournaments/{tournamentId}/matches/{matchIndex}/stats': getTournamentMatchStats,
  'GET /tournaments/{tournamentId}/matches/{matchIndex}/live': getLiveMatch,
  'GET /tournaments/{tournamentId}/champion': getTournamentChampion,
  'PUT /tournaments/{tournamentId}/players/{line}': renameTournamentPlayer,
  'DELETE /tournaments/{tournamentId}/players/{line}': removeTournamentPlayer,
  'DELETE /tournaments/{tournamentId}': deleteTournament,
  'POST /tournaments/{tournamentId}/registration': registerForTournament,
  'DELETE /tournaments/{tournamentId}/registration': withdrawFromTournament,
  'PUT /tournaments/{tournamentId}/registration-settings': setRegistrationSettings,
  'POST /tournaments/{tournamentId}/registrations/confirm': confirmRegistrations,
  'POST /tournaments/{tournamentId}/registrations/{registrationId}/unconfirm': unconfirmRegistration,
  'DELETE /tournaments/{tournamentId}/registrations/{registrationId}': removeRegistration,
  'POST /tournaments/{tournamentId}/players': addTournamentPlayers,
  'POST /tournaments/{tournamentId}/players/remove': removeAddedPlayer,
  'GET /tournament-registrations': listOwnRegistrations,
  'POST /tournaments/{tournamentId}/invitations': inviteAdministrator,
  'DELETE /tournaments/{tournamentId}/invitations/{invitationId}': cancelInvitation,
  'DELETE /tournaments/{tournamentId}/administrators/{adminId}': removeAdministrator,
  'POST /tournament-invitations/check': checkInvitation,
  'POST /tournament-invitations/accept': acceptInvitation,
  'GET /venues': listVenues,
  'GET /venues/{venueKey}/tournaments': listVenueTournaments,
};

/** Without an authorizer, so each checks the request's own credential (board-service.ts) before anything else. */
const deviceRoutes: Record<DeviceRouteKey, DeviceRouteHandler<Services>> = {
  'POST /boards/pair': pairBoard,
  'GET /board': getBoard,
  'POST /board/matches/{matchIndex}/start': startBoardMatch,
  'PUT /board/matches/{matchIndex}': saveBoardMatch,
  'PUT /board/matches/{matchIndex}/visits': saveBoardVisits,
};

/** Without an authorizer, for people who aren't signed in: each answers only for a tournament that's public. */
const publicRoutes: Record<PublicRouteKey, DeviceRouteHandler<Services>> = {
  'GET /public/tournaments/{tournamentId}': getPublicTournament,
  'GET /public/tournaments/{tournamentId}/matches/{matchIndex}/stats': getPublicMatchStats,
  'GET /public/tournaments/{tournamentId}/champion': getPublicChampion,
};

/**
 * Before the caller's account is deleted: the tournaments they created become a "Deleted player"'s, and they no longer help to
 * run any others. 202 if there's more to do: the same request again carries on.
 */
async function forgetMe({ caller }: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  return empty((await tournamentService.forgetPlayer(caller.subject)) ? 204 : 202);
}

/**
 * Stores a tournament, not drawn yet (spec: tournament-board-scoring, D28). The creator's name is their profile's,
 * copied in so a viewer never reads another player's user item.
 */
async function createTournament({ event, caller }: ApiRequest, { tournamentService, creatorNames }: Services): Promise<HttpResponse> {
  const request = parseBody(event, CreateTournamentRequestSchema);
  const creatorName = await creatorNames.findName(caller.subject);
  return json(201, await tournamentService.create(caller.subject, creatorName ?? UNNAMED_CREATOR, request));
}

/** Whether a code would let the caller create a tournament, before they fill anything in (spec: creation-codes, D11). */
async function checkCode({ event }: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  await tournamentService.checkCode(parseBody(event, CheckCodeRequestSchema));
  return empty(204);
}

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

/** Chooses who marks a match (spec: group-tournaments, D45). */
async function chooseMatchMarker({ event, caller, params }: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, ChooseMarkerRequestSchema);
  return json(200, await tournamentService.chooseMarker(params.tournamentId!, params.matchIndex!, caller.subject, request));
}

/** Who was nearest the bull, of players who are level in a group (spec: group-tournaments, D35). */
async function recordGroupBull({ event, caller, params }: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, RecordBullRequestSchema);
  return json(200, await tournamentService.recordBull(params.tournamentId!, params.group!, caller.subject, request));
}

/** Takes a player out of their group after the draw (spec: group-tournaments, D15). */
async function removeTournamentPlayer({ event, caller, params }: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, RemovePlayerRequestSchema);
  return json(200, await tournamentService.removePlayer(params.tournamentId!, params.line!, caller.subject, request));
}

async function setTournamentBoards({ event, caller, params }: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, BoardCountRequestSchema);
  return json(200, await tournamentService.setBoardCount(params.tournamentId!, caller.subject, request));
}

/** Who can view it: anyone with the link, or signed-in players only (spec: group-tournaments, D30). */
async function setTournamentVisibility({ event, caller, params }: ApiRequest, { tournamentService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, VisibilityRequestSchema);
  return json(200, await tournamentService.setVisibility(params.tournamentId!, caller.subject, request));
}

async function offerBoardPairing({ caller, params }: ApiRequest, { boardService }: Services): Promise<HttpResponse> {
  return json(201, await boardService.offerPairing(params.tournamentId!, params.board!, caller.subject));
}

async function unpairBoard({ caller, params }: ApiRequest, { boardService }: Services): Promise<HttpResponse> {
  await boardService.unpair(params.tournamentId!, params.board!, caller.subject);
  return empty(204);
}

/** The stats of a match a board scored, for anyone signed in (D6). */
/** A live-viewing tournament's match, as its viewers start from (spec: tournament-live-viewing, D8). */
async function getLiveMatch({ params }: ApiRequest, { liveService }: Services): Promise<HttpResponse> {
  return json(200, await liveService.view(params.tournamentId!, params.matchIndex!));
}

async function getTournamentMatchStats({ params }: ApiRequest, { statsService }: Services): Promise<HttpResponse> {
  return json(200, await statsService.match(params.tournamentId!, params.matchIndex!));
}

/** The winner's whole tournament, for anyone signed in (D33). */
async function getTournamentChampion({ params }: ApiRequest, { statsService }: Services): Promise<HttpResponse> {
  return json(200, await statsService.champion(params.tournamentId!));
}

type DeviceRequest = Omit<ApiRequest, 'caller'>;

async function getPublicTournament({ params }: DeviceRequest, { tournamentService }: Services): Promise<HttpResponse> {
  return json(200, await tournamentService.findPublic(params.tournamentId!));
}

async function getPublicMatchStats({ params }: DeviceRequest, { statsService }: Services): Promise<HttpResponse> {
  return json(200, await statsService.publicMatch(params.tournamentId!, params.matchIndex!));
}

async function getPublicChampion({ params }: DeviceRequest, { statsService }: Services): Promise<HttpResponse> {
  return json(200, await statsService.publicChampion(params.tournamentId!));
}

async function pairBoard({ event }: DeviceRequest, { boardService }: Services): Promise<HttpResponse> {
  return json(200, await boardService.pair(parseBody(event, PairRequestSchema).pairing));
}

async function getBoard({ event }: DeviceRequest, { boardService }: Services): Promise<HttpResponse> {
  return json(200, await boardService.view(event.headers.authorization));
}

async function startBoardMatch({ event, params }: DeviceRequest, { boardService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, StartMatchRequestSchema);
  return json(200, await boardService.start(event.headers.authorization, params.matchIndex!, request));
}

async function saveBoardMatch({ event, params }: DeviceRequest, { boardService }: Services): Promise<HttpResponse> {
  const update = parseBody(event, MatchStateSchema);
  await boardService.save(event.headers.authorization, params.matchIndex!, update);
  return empty(204);
}

/** The leg under way, after each visit (tournament-live-viewing, D5). */
async function saveBoardVisits({ event, params }: DeviceRequest, { boardService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, VisitsRequestSchema);
  await boardService.saveVisits(event.headers.authorization, params.matchIndex!, request);
  return empty(204);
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

/** Makes a link's code that lets one person help to run a tournament (spec: group-tournaments, D52). */
async function inviteAdministrator({ caller, params }: ApiRequest, { administratorService }: Services): Promise<HttpResponse> {
  return json(201, await administratorService.invite(params.tournamentId!, caller.subject));
}

async function cancelInvitation({ caller, params }: ApiRequest, { administratorService }: Services): Promise<HttpResponse> {
  return json(200, await administratorService.cancelInvitation(params.tournamentId!, params.invitationId!, caller.subject));
}

/** The creator removes an administrator, or one leaves (D54). */
async function removeAdministrator({ caller, params }: ApiRequest, { administratorService }: Services): Promise<HttpResponse> {
  return json(200, await administratorService.removeAdministrator(params.tournamentId!, params.adminId!, caller.subject));
}

/** What an invitation is to, without using it (D53). */
async function checkInvitation({ event, caller }: ApiRequest, { administratorService }: Services): Promise<HttpResponse> {
  const { code } = parseBody(event, InvitationRequestSchema);
  return json(200, await administratorService.checkInvitation(code, caller.subject));
}

/** The administrator's name is their profile's, copied in as a creator's is. */
async function acceptInvitation({ event, caller }: ApiRequest, { administratorService, creatorNames }: Services): Promise<HttpResponse> {
  const { code } = parseBody(event, InvitationRequestSchema);
  const name = (await creatorNames.findName(caller.subject)) ?? UNNAMED_CREATOR;
  return json(200, await administratorService.acceptInvitation(code, caller.subject, name));
}

/** Puts the caller down for a tournament, or on its reserve list (spec: tournament-registration, D9). */
async function registerForTournament({ event, caller, params }: ApiRequest, { registrationService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, RegisterRequestSchema);
  return json(200, await registrationService.register(params.tournamentId!, caller.subject, request));
}

async function withdrawFromTournament({ caller, params }: ApiRequest, { registrationService }: Services): Promise<HttpResponse> {
  return json(200, await registrationService.withdraw(params.tournamentId!, caller.subject));
}

async function setRegistrationSettings({ event, caller, params }: ApiRequest, { registrationService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, RegistrationSettingsRequestSchema);
  return json(200, await registrationService.setSettings(params.tournamentId!, caller.subject, request));
}

/** Those who have turned up, one or many (spec: tournament-registration, D17). */
async function confirmRegistrations({ event, caller, params }: ApiRequest, { registrationService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, ConfirmRequestSchema);
  return json(200, await registrationService.confirm(params.tournamentId!, caller.subject, request));
}

async function unconfirmRegistration({ caller, params }: ApiRequest, { registrationService }: Services): Promise<HttpResponse> {
  return json(200, await registrationService.unconfirm(params.tournamentId!, params.registrationId!, caller.subject));
}

async function removeRegistration({ caller, params }: ApiRequest, { registrationService }: Services): Promise<HttpResponse> {
  return json(200, await registrationService.remove(params.tournamentId!, params.registrationId!, caller.subject));
}

/** Players added by hand before the draw (spec: tournament-registration, D21). */
async function addTournamentPlayers({ event, caller, params }: ApiRequest, { registrationService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, AddPlayersRequestSchema);
  return json(200, await registrationService.addPlayers(params.tournamentId!, caller.subject, request));
}

async function removeAddedPlayer({ event, caller, params }: ApiRequest, { registrationService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, RemoveAddedPlayerRequestSchema);
  return json(200, await registrationService.removeAdded(params.tournamentId!, caller.subject, request));
}

/** What the caller has registered for, for the list of tournaments to mark (spec: tournament-registration, D8). */
async function listOwnRegistrations({ caller }: ApiRequest, { registrationService }: Services): Promise<HttpResponse> {
  return json(200, { registrations: await registrationService.listOwn(caller.subject) });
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
  return createApiHandler(routes, services, logger, { ...deviceRoutes, ...publicRoutes });
}

// Created once per execution environment, so warm invocations reuse the client and its connections. Its endpoint, region
// and credentials come from the standard AWS environment (AWS_ENDPOINT_URL_DYNAMODB locally).
const config = loadConfig();
const documentClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const tables = {
  tournaments: config.tournamentsTableName,
  venues: config.venuesTableName,
  scoring: config.tournamentScoringTableName,
};
const tournaments = new DynamoDbTournamentRepository(documentClient, tables);
const boards = new DynamoDbBoardRepository(documentClient, tables);
// With the function's own role, whose credentials Lambda puts in the environment (spec: tournament-live-viewing, D2, D9).
const publisher = livePublisherOf(config, fromEnv());

const notifier = notifierOf(config);

/** Waits for up to this long, at random. */
const upTo = (mostMs: number) => wait(Math.random() * mostMs);

export const handler = createHandler({
  tournamentService: new TournamentService(tournaments, randomInt, undefined, publisher, notifier),
  administratorService: new AdministratorService(tournaments),
  registrationService: new RegistrationService(tournaments, upTo, notifier),
  boardService: new BoardService(tournaments, boards, upTo, undefined, publisher),
  statsService: new TournamentStatsService(tournaments, boards),
  liveService: new LiveMatchService(tournaments, boards),
  creatorNames: new DynamoDbCreatorNames((query) => documentClient.send(new GetCommand(query)), config.usersTableName),
});
