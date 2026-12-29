import { randomUUID } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import { type ApiRequest, type DeviceRouteHandler, type RouteHandler, createApiHandler, parseBody } from '@dartsy/shared/api-handler';
import { type CreatorNames, DynamoDbCreatorNames, UNNAMED_CREATOR } from '@dartsy/shared/creator-names';
import { type HttpResponse, badRequest, empty, json } from '@dartsy/shared/http';
import { loadConfig, logger } from './config';
import {
  CheckCodeRequestSchema,
  CreateLeagueRequestSchema,
  CreateSeasonRequestSchema,
  EditLeagueRequestSchema,
  EditSeasonRequestSchema,
  InvitationRequestSchema,
  PlayOffIdSchema,
  RemoveTeamRequestSchema,
  RenameTeamRequestSchema,
  SaveFixturesRequestSchema,
  SavePlayOffRequestSchema,
  SaveResultRequestSchema,
  SeasonStatusRequestSchema,
} from './league';
import { DynamoDbLeagueRepository } from './league-repository';
import { LeagueService } from './league-service';
import type { PublicRouteKey, RouteKey } from './routes';

/*
 * Lambda entry point for leagues, behind the same API Gateway HTTP API as match-engine (payload format 2.0), with one
 * route per endpoint (routes.ts). The tables below are every route this service answers: the first has a JWT authorizer
 * on each, and the second is for people who aren't signed in. shared's createApiHandler does the rest (caller, route
 * matching, errors, the request log line).
 */

export interface Services {
  leagueService: LeagueService;
  creatorNames: CreatorNames;
}

/** One function per route key: the Record type makes TypeScript require exactly the keys in routes.ts. */
const routes: Record<RouteKey, RouteHandler<Services>> = {
  'POST /leagues': createLeague,
  'POST /leagues/forgetMe': forgetMe,
  'POST /league-codes/check': checkCode,
  'GET /leagues': listLeagues,
  'GET /league-addresses/{address}': checkAddress,
  'GET /leagues/{leagueId}': getLeague,
  'PUT /leagues/{leagueId}': editLeague,
  'DELETE /leagues/{leagueId}': deleteLeague,
  'POST /leagues/{leagueId}/seasons': createSeason,
  'PUT /leagues/{leagueId}/seasons/{seasonId}': editSeason,
  'DELETE /leagues/{leagueId}/seasons/{seasonId}': deleteSeason,
  'PUT /leagues/{leagueId}/seasons/{seasonId}/status': setSeasonStatus,
  'GET /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}': getDivision,
  'PUT /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}/fixtures': saveFixtures,
  'PUT /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}/fixtures/{fixtureId}/result': saveResult,
  'PUT /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}/teams/{teamId}': renameTeam,
  'PUT /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}/teams/{teamId}/removal': removeTeam,
  'PUT /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}/play-offs/{playOffId}': savePlayOff,
  'DELETE /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}/play-offs/{playOffId}': deletePlayOff,
  'POST /leagues/{leagueId}/invitations': invite,
  'DELETE /leagues/{leagueId}/invitations/{invitationId}': cancelInvitation,
  'DELETE /leagues/{leagueId}/administrators/{adminId}': removeAdministrator,
  'POST /league-invitations/check': checkInvitation,
  'POST /league-invitations/accept': acceptInvitation,
};

/** Without an authorizer, so each may only return what anyone can see (spec: leagues, D38). */
const publicRoutes: Record<PublicRouteKey, DeviceRouteHandler<Services>> = {
  'GET /public/leagues/{leagueId}': getPublicLeague,
  'GET /public/leagues/{leagueId}/seasons/{seasonId}/divisions/{division}': getPublicDivision,
};

/**
 * Before the caller's account is deleted: they become a "Deleted player" in the leagues they run. 202 if there's more to
 * do: the same request again carries on.
 */
async function forgetMe({ caller }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  return empty((await leagueService.forgetAdministrator(caller.subject)) ? 204 : 202);
}

/** The creator's name is their profile's, copied in so that a viewer never reads another player's user item. */
async function createLeague({ event, caller }: ApiRequest, { leagueService, creatorNames }: Services): Promise<HttpResponse> {
  const request = parseBody(event, CreateLeagueRequestSchema);
  const creatorName = await creatorNames.findName(caller.subject);
  return json(201, await leagueService.create(caller.subject, creatorName ?? UNNAMED_CREATOR, request));
}

/** Whether a code would let the caller create a league or season, before they fill anything in (spec: creation-codes, D11). */
async function checkCode({ event }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  await leagueService.checkCode(parseBody(event, CheckCodeRequestSchema));
  return empty(204);
}

/** ?list=active, finished or mine. */
async function listLeagues({ event, caller }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  return json(200, { leagues: await leagueService.list(caller.subject, event.queryStringParameters?.list) });
}

async function checkAddress({ params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  return json(200, { isFree: await leagueService.isAddressFree(params.address!) });
}

/** By ID or address. */
async function getLeague({ caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  return json(200, await leagueService.find(params.leagueId!, caller.subject));
}

async function editLeague({ event, caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, EditLeagueRequestSchema);
  return json(200, await leagueService.edit(params.leagueId!, caller.subject, request));
}

/** A 204 once it's gone, or a 202 if there's more to delete: the caller asks again. */
async function deleteLeague({ caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  return empty((await leagueService.delete(params.leagueId!, caller.subject)) ? 204 : 202);
}

async function createSeason({ event, caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, CreateSeasonRequestSchema);
  return json(201, await leagueService.createSeason(params.leagueId!, caller.subject, request));
}

async function editSeason({ event, caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, EditSeasonRequestSchema);
  return json(200, await leagueService.editSeason(params.leagueId!, params.seasonId!, caller.subject, request));
}

/** Returns the league without it. */
async function deleteSeason({ caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  return json(200, await leagueService.deleteSeason(params.leagueId!, params.seasonId!, caller.subject));
}

async function setSeasonStatus({ event, caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, SeasonStatusRequestSchema);
  return json(200, await leagueService.setStatus(params.leagueId!, params.seasonId!, caller.subject, request));
}

async function getDivision({ caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  return json(200, await leagueService.findDivision(params.leagueId!, params.seasonId!, params.division!, caller.subject));
}

async function saveFixtures({ event, caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, SaveFixturesRequestSchema);
  const { leagueId, seasonId, division } = params;
  return json(200, await leagueService.saveFixtures(leagueId!, seasonId!, division!, caller.subject, request));
}

/** Returns the division, with its table and stats worked out again. */
async function saveResult({ event, caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, SaveResultRequestSchema);
  const { leagueId, seasonId, division, fixtureId } = params;
  return json(200, await leagueService.saveResult(leagueId!, seasonId!, division!, fixtureId!, caller.subject, request));
}

async function renameTeam({ event, caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, RenameTeamRequestSchema);
  const { leagueId, seasonId, division, teamId } = params;
  return json(200, await leagueService.renameTeam(leagueId!, seasonId!, division!, teamId!, caller.subject, request));
}

async function removeTeam({ event, caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, RemoveTeamRequestSchema);
  const { leagueId, seasonId, division, teamId } = params;
  return json(200, await leagueService.removeTeam(leagueId!, seasonId!, division!, teamId!, caller.subject, request));
}

/** Returns the division in the path, whether or not it's one of the play-off's. */
async function savePlayOff({ event, caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, SavePlayOffRequestSchema);
  const { leagueId, seasonId, division, playOffId } = params;
  if (!PlayOffIdSchema.safeParse(playOffId).success) throw badRequest('Not a play-off ID');
  return json(200, await leagueService.savePlayOff(leagueId!, seasonId!, division!, playOffId!, caller.subject, request));
}

/** As savePlayOff. */
async function deletePlayOff({ caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  const { leagueId, seasonId, division, playOffId } = params;
  return json(200, await leagueService.deletePlayOff(leagueId!, seasonId!, division!, playOffId!, caller.subject));
}

/** The only response that ever has the invitation's code. */
async function invite({ caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  return json(201, await leagueService.invite(params.leagueId!, caller.subject));
}

async function cancelInvitation({ caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  return json(200, await leagueService.cancelInvitation(params.leagueId!, params.invitationId!, caller.subject));
}

/** Or lets one leave. A 204 if they can't see the league any more. */
async function removeAdministrator({ caller, params }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  const league = await leagueService.removeAdministrator(params.leagueId!, params.adminId!, caller.subject);
  return league === null ? empty(204) : json(200, league);
}

async function checkInvitation({ event, caller }: ApiRequest, { leagueService }: Services): Promise<HttpResponse> {
  const { code } = parseBody(event, InvitationRequestSchema);
  return json(200, await leagueService.checkInvitation(code, caller.subject));
}

/** Their name is their profile's, as a creator's is. */
async function acceptInvitation({ event, caller }: ApiRequest, { leagueService, creatorNames }: Services): Promise<HttpResponse> {
  const { code } = parseBody(event, InvitationRequestSchema);
  const name = await creatorNames.findName(caller.subject);
  return json(200, await leagueService.acceptInvitation(code, caller.subject, name ?? UNNAMED_CREATOR));
}

/** By ID or address, as getLeague. */
async function getPublicLeague({ params }: Omit<ApiRequest, 'caller'>, { leagueService }: Services): Promise<HttpResponse> {
  return json(200, await leagueService.findPublic(params.leagueId!));
}

async function getPublicDivision({ params }: Omit<ApiRequest, 'caller'>, { leagueService }: Services): Promise<HttpResponse> {
  return json(200, await leagueService.findPublicDivision(params.leagueId!, params.seasonId!, params.division!));
}

/** Creates a handler over the given services. Tests pass services built on fakes; Lambda uses the ones below. */
export function createHandler(services: Services) {
  return createApiHandler(routes, services, logger, publicRoutes);
}

// Created once per execution environment, so warm invocations reuse the client and its connections. Its endpoint, region
// and credentials come from the standard AWS environment (AWS_ENDPOINT_URL_DYNAMODB locally).
const config = loadConfig();
const documentClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

export const handler = createHandler({
  leagueService: new LeagueService(new DynamoDbLeagueRepository(documentClient, config.leaguesTableName), randomUUID),
  creatorNames: new DynamoDbCreatorNames((query) => documentClient.send(new GetCommand(query)), config.usersTableName),
});
