import { PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { beforeEach, describe, expect, it } from 'vitest';
import { AccountDeletionService } from '../src/account-deletion';
import { createHandler } from '../src/handler';
import type { HttpResponse } from '@dartsy/shared/http';
import { MatchHistoryService } from '../src/match-history';
import { DynamoDbMatchHistoryRepository } from '../src/match-history-repository';
import { DynamoDbMatchRepository } from '../src/match-repository';
import { MatchService } from '../src/match-service';
import { Bobs27Service } from '../src/bobs-27';
import { Bobs27HistoryService } from '../src/bobs-27-history';
import { DynamoDbBobs27HistoryRepository } from '../src/bobs-27-history-repository';
import { CricketService } from '../src/cricket';
import { CricketHistoryService } from '../src/cricket-history';
import { DynamoDbCricketHistoryRepository } from '../src/cricket-history-repository';
import { Finish121Service } from '../src/finish-121';
import { Finish121HistoryService } from '../src/finish-121-history';
import { DynamoDbFinish121HistoryRepository } from '../src/finish-121-history-repository';
import { RoundTheBoardService } from '../src/round-the-board';
import { RoundTheBoardHistoryService } from '../src/round-the-board-history';
import { DynamoDbRoundTheBoardHistoryRepository } from '../src/round-the-board-history-repository';
import { DynamoDbPlayerHistory } from '../src/player-history-repository';
import { DynamoDbUserRepository, EMPTY_LIFETIME_STATS } from '../src/user-repository';
import { UserService } from '../src/user-service';
import { useDynamoDbLocal } from './dynamodb-local';
import { type EventOptions, apiEvent } from './events';
import { FakePublisher, FakeRoundTheBoardPublisher, FakeUserInfoClient, fixtureJson, playLegs } from './fakes';

/*
 * The handler wired to the real DynamoDB repositories, driven by payload 2.0 events. handler.test.ts covers each
 * endpoint's cases over in-memory fakes; these check that the layers fit together against a real table, as a player
 * goes through the app. Only the queue and Cognito are faked (each has its own tests).
 */

const dynamo = useDynamoDbLocal();

let publisher: FakePublisher;
let matches: DynamoDbMatchRepository;
let handler: ReturnType<typeof createHandler>;
/** The tables a player's finished games are in, the matches' first. */
let historyTables: string[];
let deletedSignIns: string[];

beforeEach(async () => {
  const users = new DynamoDbUserRepository(dynamo.client, await dynamo.createTable('users', 'idpSubject'));
  matches = new DynamoDbMatchRepository(dynamo.client, await dynamo.createTable('matches', 'matchId'));
  publisher = new FakePublisher();
  deletedSignIns = [];
  const [matchHistory, roundTheBoard, bobs27, finish121, cricket] = await Promise.all([
    dynamo.createMatchHistoryTable(),
    ...Array.from({ length: 4 }, () => dynamo.createRoundTheBoardHistoryTable()),
  ]) as [string, string, string, string, string];
  historyTables = [matchHistory, roundTheBoard, bobs27, finish121, cricket];
  handler = createHandler({
    matchService: new MatchService(matches, publisher),
    userService: new UserService(users, new FakeUserInfoClient({ email: 'alice@example.com', name: 'Alice' })),
    accountDeletionService: new AccountDeletionService(
      historyTables.map((table, i) => new DynamoDbPlayerHistory(dynamo.client, table, i === 0 ? 'matchId' : 'gameId')),
      users,
      { delete: async (username) => void deletedSignIns.push(username) },
    ),
    matchHistoryService: new MatchHistoryService(
      new DynamoDbMatchHistoryRepository(dynamo.client, matchHistory),
    ),
    roundTheBoardService: new RoundTheBoardService(new FakeRoundTheBoardPublisher()),
    roundTheBoardHistoryService: new RoundTheBoardHistoryService(
      new DynamoDbRoundTheBoardHistoryRepository(dynamo.client, roundTheBoard),
    ),
    bobs27Service: new Bobs27Service(new FakeRoundTheBoardPublisher()),
    bobs27HistoryService: new Bobs27HistoryService(
      new DynamoDbBobs27HistoryRepository(dynamo.client, bobs27),
    ),
    finish121Service: new Finish121Service(new FakeRoundTheBoardPublisher()),
    finish121HistoryService: new Finish121HistoryService(
      new DynamoDbFinish121HistoryRepository(dynamo.client, finish121),
    ),
    cricketService: new CricketService(new FakeRoundTheBoardPublisher()),
    cricketHistoryService: new CricketHistoryService(
      new DynamoDbCricketHistoryRepository(dynamo.client, cricket),
    ),
  });
});

function call(method: string, path: string, options?: EventOptions): Promise<HttpResponse> {
  return handler(apiEvent(method, path, options));
}

const bodyOf = (response: HttpResponse) => JSON.parse(response.body!);

/** The UI's score update for the given match, with optional changes. */
function update(matchId: string, change: (json: Record<string, any>) => void = () => {}): Record<string, any> {
  const json = fixtureJson('ui-update.json');
  json.matchId = matchId;
  change(json);
  return json;
}

async function configure(): Promise<string> {
  const response = await call('POST', '/match/local/configure', { body: fixtureJson('configure-request.json') });
  expect(response.statusCode).toBe(201);
  return response.body!;
}

describe('a player signing up and editing their profile', () => {
  it('registers once, reads the profile and zero stats, and edits name and location', async () => {
    expect((await call('GET', '/user/me')).statusCode).toBe(404);

    expect((await call('PUT', '/user/me')).statusCode).toBe(200);
    expect((await call('PUT', '/user/me')).statusCode).toBe(200);
    expect(bodyOf(await call('GET', '/user/me'))).toEqual({
      idpSubject: 'alice',
      email: 'alice@example.com',
      name: 'Alice',
      location: null,
      roles: ['ROLE_USER'],
      lifetimeStats: null,
      tournamentEmails: true,
    });
    expect(bodyOf(await call('GET', '/user/me/lifetimeStats'))).toEqual(EMPTY_LIFETIME_STATS);

    const edit = await call('PUT', '/user/me/profile', {
      body: { name: 'Alice B', location: 'GB', roles: ['ROLE_ADMIN'] },
    });
    expect(edit.statusCode).toBe(204);
    expect(bodyOf(await call('GET', '/user/me'))).toMatchObject({
      name: 'Alice B',
      location: 'GB',
      roles: ['ROLE_USER'],
    });
  });
});

describe('a player playing a match', () => {
  it('creates, saves, restores and completes it; ignores a stale copy, republishes a resent final save', async () => {
    const matchId = await configure();

    // A leg in progress: saved, and restored as saved.
    expect((await call('PUT', `/match/local/${matchId}/updateState`, { body: update(matchId) })).statusCode).toBe(204);
    const restored = bodyOf(await call('GET', `/match/restore/${matchId}`));
    expect(restored.initiatorUserMatchState.scores).toHaveLength(1);

    // The final save, then a stale copy from another device: published once.
    const final = update(matchId, (json) => {
      playLegs(json, 2, 0, 'COMPLETED');
    });
    expect((await call('PUT', `/match/local/${matchId}/updateState`, { body: final })).statusCode).toBe(204);
    expect((await call('PUT', `/match/local/${matchId}/updateState`, { body: update(matchId) })).statusCode).toBe(204);
    expect(publisher.published).toHaveLength(1);
    expect(publisher.published[0]).toMatchObject({ matchId, matchStatus: 'COMPLETED' });

    // The final save sent again (its response was lost): published again, as the stored copy; the queue and
    // match-completion drop the duplicate.
    expect((await call('PUT', `/match/local/${matchId}/updateState`, { body: final })).statusCode).toBe(204);
    expect(publisher.published).toHaveLength(2);
    expect(publisher.published[1]).toEqual(publisher.published[0]);
    expect(bodyOf(await call('GET', `/match/restore/${matchId}`)).matchStatus).toBe('COMPLETED');
  });

  it('rejects a stale save with fewer legs played (409) and keeps the newer copy', async () => {
    const matchId = await configure();
    const oneLeg = update(matchId, (json) => playLegs(json, 1, 0));
    await call('PUT', `/match/local/${matchId}/updateState`, { body: oneLeg });

    expect((await call('PUT', `/match/local/${matchId}/updateState`, { body: update(matchId) })).statusCode).toBe(409);
    expect(bodyOf(await call('GET', `/match/restore/${matchId}`)).initiatorUserMatchState.legsWon).toBe(1);
  });

  it('ignores a save that read the match before another device completed it', async () => {
    const matchId = await configure();
    const final = update(matchId, (json) => {
      playLegs(json, 2, 0, 'COMPLETED');
    });
    // The other device's final save lands after this request has read the match, before it writes.
    const save = matches.save.bind(matches);
    let raced = false;
    matches.save = async (matchState) => {
      if (!raced) {
        raced = true;
        await save(JSON.parse(JSON.stringify(final)));
      }
      return save(matchState);
    };

    const response = await call('PUT', `/match/local/${matchId}/updateState`, { body: update(matchId) });

    expect(response.statusCode).toBe(204);
    const stored = bodyOf(await call('GET', `/match/restore/${matchId}`));
    expect(stored).toMatchObject({ matchStatus: 'COMPLETED', initiatorUserMatchState: { legsWon: 2 } });
    // The other device's own request publishes the match; this one, which lost, must not publish it again.
    expect(publisher.published).toHaveLength(0);
  });

  it('publishes a completed match whose write the SDK retried after it had committed', async () => {
    const matchId = await configure();
    // The first attempt commits but its response is lost; the SDK's retry then fails the save condition.
    const save = matches.save.bind(matches);
    matches.save = async (matchState) => {
      await save(matchState);
      return save(matchState);
    };
    const final = update(matchId, (json) => playLegs(json, 2, 0, 'COMPLETED'));

    expect((await call('PUT', `/match/local/${matchId}/updateState`, { body: final })).statusCode).toBe(204);

    expect(publisher.published).toHaveLength(1);
    expect(publisher.published[0]).toMatchObject({ matchId, matchStatus: 'COMPLETED' });
  });

  it("keeps one player's match from another", async () => {
    const matchId = await configure();

    expect((await call('GET', `/match/restore/${matchId}`, { subject: 'mallory' })).statusCode).toBe(403);
    expect((await call('GET', '/match/restore/no-such-match')).statusCode).toBe(404);
  });
});

describe('a player deleting their account', () => {
  it("leaves nothing of theirs in any table, and everything of everyone else's", async () => {
    for (const subject of ['alice', 'bob']) {
      await call('PUT', '/user/me', { subject });
      for (const [i, TableName] of historyTables.entries()) {
        const key = i === 0 ? { matchId: 'm1' } : { gameId: 'g1' };
        await dynamo.client.send(
          new PutCommand({ TableName, Item: { idpSubject: subject, ...key, completedAt: '2026-12-10T18:30:00.000Z' } }),
        );
      }
    }

    expect((await call('DELETE', '/user/me', { claims: { username: 'google_1' } })).statusCode).toBe(204);

    expect(deletedSignIns).toEqual(['google_1']);
    expect((await call('GET', '/user/me')).statusCode).toBe(404);
    expect((await call('GET', '/user/me', { subject: 'bob' })).statusCode).toBe(200);
    for (const TableName of historyTables) {
      const { Items = [] } = await dynamo.client.send(new ScanCommand({ TableName }));
      expect(Items.map((item) => item.idpSubject)).toEqual(['bob']);
    }
  });
});
