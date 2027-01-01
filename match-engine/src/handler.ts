import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { SQSClient } from '@aws-sdk/client-sqs';
import { type ApiRequest, type RouteHandler, createApiHandler, parseBody } from '@dartsy/shared/api-handler';
import { type HttpResponse, empty, json, notFound, text } from '@dartsy/shared/http';
import { MatchConfigRequestSchema, MatchStateSchema, ProfileUpdateSchema, TournamentEmailsSchema } from '@dartsy/shared/match-state';
import { AccountDeletionService } from './account-deletion';
import { Bobs27RequestSchema, Bobs27Service } from './bobs-27';
import { Bobs27HistoryService } from './bobs-27-history';
import { DynamoDbBobs27HistoryRepository } from './bobs-27-history-repository';
import { CognitoSignIns } from './cognito-sign-ins';
import { CognitoUserInfoClient } from './cognito-user-info';
import { loadConfig, logger } from './config';
import { CricketRequestSchema, CricketService } from './cricket';
import { CricketHistoryService } from './cricket-history';
import { DynamoDbCricketHistoryRepository } from './cricket-history-repository';
import { Finish121RequestSchema, Finish121Service } from './finish-121';
import { Finish121HistoryService } from './finish-121-history';
import { DynamoDbFinish121HistoryRepository } from './finish-121-history-repository';
import { SqsMatchCompletionPublisher } from './match-completion-publisher';
import { MatchHistoryService } from './match-history';
import { DynamoDbMatchHistoryRepository } from './match-history-repository';
import { DynamoDbMatchRepository } from './match-repository';
import { MatchService } from './match-service';
import { DynamoDbPlayerHistory } from './player-history-repository';
import { RoundTheBoardRequestSchema, RoundTheBoardService } from './round-the-board';
import { RoundTheBoardHistoryService } from './round-the-board-history';
import { DynamoDbRoundTheBoardHistoryRepository } from './round-the-board-history-repository';
import { SqsRoundTheBoardPublisher } from './round-the-board-publisher';
import type { RouteKey } from './routes';
import { DynamoDbUserRepository, createDocumentClient } from './user-repository';
import { UserService } from './user-service';

/*
 * Lambda entry point behind an API Gateway HTTP API (payload format 2.0) with one route per endpoint (routes.ts) and a
 * JWT authorizer on each (D3, D4). The table below is every route this service answers; tournaments and venues, on the
 * same API, are tournament-service's, and leagues league-service's. shared's createApiHandler does the rest (caller, route matching, errors, the
 * request log line).
 */

export interface Services {
  matchService: MatchService;
  userService: UserService;
  accountDeletionService: AccountDeletionService;
  matchHistoryService: MatchHistoryService;
  roundTheBoardService: RoundTheBoardService;
  roundTheBoardHistoryService: RoundTheBoardHistoryService;
  bobs27Service: Bobs27Service;
  bobs27HistoryService: Bobs27HistoryService;
  finish121Service: Finish121Service;
  finish121HistoryService: Finish121HistoryService;
  cricketService: CricketService;
  cricketHistoryService: CricketHistoryService;
}

/** One function per route key: the Record type makes TypeScript require exactly the keys in routes.ts. */
const routes: Record<RouteKey, RouteHandler<Services>> = {
  'POST /match/local/configure': configureMatch,
  'PUT /match/local/{matchId}/updateState': updateMatchState,
  'GET /match/restore/{matchId}': restoreMatch,
  'GET /user/me': getMe,
  'PUT /user/me': registerMe,
  'DELETE /user/me': deleteMe,
  'PUT /user/me/profile': updateProfile,
  'PUT /user/me/tournamentEmails': setTournamentEmails,
  'GET /user/me/lifetimeStats': getLifetimeStats,
  'GET /user/me/matches': listMatchHistory,
  'GET /user/me/matches/{matchId}': getMatchHistory,
  'POST /practice/roundTheBoard': completeRoundTheBoard,
  'GET /practice/roundTheBoard/history': listRoundTheBoardHistory,
  'POST /practice/bobs27': completeBobs27,
  'GET /practice/bobs27/history': listBobs27History,
  'POST /practice/finish121': completeFinish121,
  'GET /practice/finish121/history': listFinish121History,
  'POST /practice/cricket': completeCricket,
  'GET /practice/cricket/history': listCricketHistory,
};

async function configureMatch({ event, caller }: ApiRequest, { matchService }: Services): Promise<HttpResponse> {
  const request = parseBody(event, MatchConfigRequestSchema);
  const matchId = await matchService.configure(caller.subject, request);
  // The bare ID as text: the UI reads it with response.text().
  return text(201, matchId);
}

async function updateMatchState({ event, caller, params }: ApiRequest, { matchService }: Services): Promise<HttpResponse> {
  const matchId = params.matchId!;
  await matchService.updateState(matchId, caller.subject, parseBody(event, MatchStateSchema));
  return empty(204);
}

async function restoreMatch({ caller, params }: ApiRequest, { matchService }: Services): Promise<HttpResponse> {
  const matchId = params.matchId!;
  return json(200, await matchService.restore(matchId, caller.subject));
}

/** Read only: 404 if the caller hasn't registered yet (the UI then calls PUT). */
async function getMe({ caller }: ApiRequest, { userService }: Services): Promise<HttpResponse> {
  const user = await userService.findUser(caller.subject);
  if (user === undefined) {
    throw notFound(`User ${caller.subject} is not registered`);
  }
  return json(200, user);
}

/** Registers the caller on first sign-in. Idempotent: returns the existing user if there is one. */
async function registerMe({ caller }: ApiRequest, { userService }: Services): Promise<HttpResponse> {
  return json(200, await userService.findOrRegister(caller.subject, caller.accessToken));
}

/** Deletes the caller's account. 202 if there's more to delete: the same request again carries on. */
async function deleteMe({ event, caller }: ApiRequest, { accountDeletionService }: Services): Promise<HttpResponse> {
  const { username } = event.requestContext.authorizer.jwt.claims;
  // Before anything is deleted: without it, the account couldn't be deleted completely.
  if (typeof username !== 'string' || username === '') throw new Error('The access token has no username');
  return empty((await accountDeletionService.delete(caller.subject, username)) ? 204 : 202);
}

async function updateProfile({ event, caller }: ApiRequest, { userService }: Services): Promise<HttpResponse> {
  await userService.updateProfile(caller.subject, parseBody(event, ProfileUpdateSchema));
  return empty(204);
}

/** Turns the emails about tournaments they've registered for on or off (spec: tournament-registration, D29). */
async function setTournamentEmails({ event, caller }: ApiRequest, { userService }: Services): Promise<HttpResponse> {
  await userService.setTournamentEmails(caller.subject, parseBody(event, TournamentEmailsSchema).isOn);
  return empty(204);
}

async function getLifetimeStats({ caller }: ApiRequest, { userService }: Services): Promise<HttpResponse> {
  return json(200, await userService.getLifetimeStats(caller.subject));
}

/** A page of the caller's completed matches, newest first. ?cursor= is the previous page's nextCursor. */
async function listMatchHistory({ event, caller }: ApiRequest, { matchHistoryService }: Services): Promise<HttpResponse> {
  return json(200, await matchHistoryService.list(caller.subject, event.queryStringParameters?.cursor));
}

/** One of the caller's completed matches, with every leg. */
async function getMatchHistory({ caller, params }: ApiRequest, { matchHistoryService }: Services): Promise<HttpResponse> {
  const matchId = params.matchId!;
  return json(200, await matchHistoryService.find(caller.subject, matchId));
}

/** A finished Round the Board game, for the caller's history. 202: it's stored once match-completion has it. */
async function completeRoundTheBoard({ event, caller }: ApiRequest, { roundTheBoardService }: Services): Promise<HttpResponse> {
  await roundTheBoardService.complete(caller.subject, parseBody(event, RoundTheBoardRequestSchema));
  return empty(202);
}

/** A page of the caller's finished Round the Board games, newest first. ?cursor= is the previous page's nextCursor. */
async function listRoundTheBoardHistory(
  { event, caller }: ApiRequest,
  { roundTheBoardHistoryService }: Services,
): Promise<HttpResponse> {
  return json(200, await roundTheBoardHistoryService.list(caller.subject, event.queryStringParameters?.cursor));
}

/** A finished Bob's 27 game, for the caller's history. 202: it's stored once match-completion has it. */
async function completeBobs27({ event, caller }: ApiRequest, { bobs27Service }: Services): Promise<HttpResponse> {
  await bobs27Service.complete(caller.subject, parseBody(event, Bobs27RequestSchema));
  return empty(202);
}

/** A page of the caller's finished Bob's 27 games, newest first. ?cursor= is the previous page's nextCursor. */
async function listBobs27History({ event, caller }: ApiRequest, { bobs27HistoryService }: Services): Promise<HttpResponse> {
  return json(200, await bobs27HistoryService.list(caller.subject, event.queryStringParameters?.cursor));
}

/** A finished 121 Finish game, for the caller's history. 202: it's stored once match-completion has it. */
async function completeFinish121({ event, caller }: ApiRequest, { finish121Service }: Services): Promise<HttpResponse> {
  await finish121Service.complete(caller.subject, parseBody(event, Finish121RequestSchema));
  return empty(202);
}

/** A page of the caller's finished 121 Finish games, newest first. ?cursor= is the previous page's nextCursor. */
async function listFinish121History(
  { event, caller }: ApiRequest,
  { finish121HistoryService }: Services,
): Promise<HttpResponse> {
  return json(200, await finish121HistoryService.list(caller.subject, event.queryStringParameters?.cursor));
}

/** A finished Cricket game, for the caller's history. 202: it's stored once match-completion has it. */
async function completeCricket({ event, caller }: ApiRequest, { cricketService }: Services): Promise<HttpResponse> {
  await cricketService.complete(caller.subject, parseBody(event, CricketRequestSchema));
  return empty(202);
}

/** A page of the caller's finished Cricket games, newest first. ?cursor= is the previous page's nextCursor. */
async function listCricketHistory(
  { event, caller }: ApiRequest,
  { cricketHistoryService }: Services,
): Promise<HttpResponse> {
  return json(200, await cricketHistoryService.list(caller.subject, event.queryStringParameters?.cursor));
}

/** Creates a handler over the given services. Tests pass services built on fakes; Lambda uses the ones below. */
export function createHandler(services: Services) {
  return createApiHandler(routes, services, logger);
}

// Created once per execution environment, so warm invocations reuse the clients and their connections.
const config = loadConfig();
const documentClient = createDocumentClient();
const sqs = new SQSClient({});
const userRepository = new DynamoDbUserRepository(documentClient, config.usersTableName);
const practicePublisher = new SqsRoundTheBoardPublisher(sqs, config.roundTheBoardQueueUrl);

export const handler = createHandler({
  matchService: new MatchService(
    new DynamoDbMatchRepository(documentClient, config.matchesTableName),
    new SqsMatchCompletionPublisher(sqs, config.matchCompletionQueueUrl),
  ),
  userService: new UserService(userRepository, new CognitoUserInfoClient(config.userInfoUrl)),
  accountDeletionService: new AccountDeletionService(
    [
      new DynamoDbPlayerHistory(documentClient, config.matchHistoryTableName, 'matchId'),
      new DynamoDbPlayerHistory(documentClient, config.roundTheBoardHistoryTableName, 'gameId'),
      new DynamoDbPlayerHistory(documentClient, config.bobs27HistoryTableName, 'gameId'),
      new DynamoDbPlayerHistory(documentClient, config.finish121HistoryTableName, 'gameId'),
      new DynamoDbPlayerHistory(documentClient, config.cricketHistoryTableName, 'gameId'),
    ],
    userRepository,
    new CognitoSignIns(new CognitoIdentityProviderClient({}), config.userPoolId),
  ),
  matchHistoryService: new MatchHistoryService(
    new DynamoDbMatchHistoryRepository(documentClient, config.matchHistoryTableName),
  ),
  roundTheBoardService: new RoundTheBoardService(practicePublisher),
  roundTheBoardHistoryService: new RoundTheBoardHistoryService(
    new DynamoDbRoundTheBoardHistoryRepository(documentClient, config.roundTheBoardHistoryTableName),
  ),
  bobs27Service: new Bobs27Service(practicePublisher),
  bobs27HistoryService: new Bobs27HistoryService(
    new DynamoDbBobs27HistoryRepository(documentClient, config.bobs27HistoryTableName),
  ),
  finish121Service: new Finish121Service(practicePublisher),
  finish121HistoryService: new Finish121HistoryService(
    new DynamoDbFinish121HistoryRepository(documentClient, config.finish121HistoryTableName),
  ),
  cricketService: new CricketService(practicePublisher),
  cricketHistoryService: new CricketHistoryService(
    new DynamoDbCricketHistoryRepository(documentClient, config.cricketHistoryTableName),
  ),
});
