import type { Context } from 'aws-lambda';
import { beforeEach, describe, expect, it } from 'vitest';
import { AccountDeletionService } from '../src/account-deletion';
import { createHandler } from '../src/handler';
import type { HttpResponse } from '@dartsy/shared/http';
import { MatchHistoryService } from '../src/match-history';
import { MatchService } from '../src/match-service';
import { Bobs27Service } from '../src/bobs-27';
import { Bobs27HistoryService } from '../src/bobs-27-history';
import { CricketService } from '../src/cricket';
import { CricketHistoryService } from '../src/cricket-history';
import { Finish121Service } from '../src/finish-121';
import { Finish121HistoryService } from '../src/finish-121-history';
import { RoundTheBoardService } from '../src/round-the-board';
import { RoundTheBoardHistoryService } from '../src/round-the-board-history';
import { EMPTY_LIFETIME_STATS } from '../src/user-repository';
import { UserService } from '../src/user-service';
import { type EventOptions, apiEvent } from './events';
import {
  FakeMatchHistoryRepository,
  FakeMatchRepository,
  FakePublisher,
  FakeBobs27HistoryRepository,
  FakeCricketHistoryRepository,
  FakeFinish121HistoryRepository,
  FakeRoundTheBoardHistoryRepository,
  FakeRoundTheBoardPublisher,
  FakeUserInfoClient,
  FakeUserRepository,
  fixtureJson,
  fixtureText,
  historyItem,
  bobs27Best,
  bobs27Item,
  cricketBest,
  cricketItem,
  finish121Best,
  finish121Item,
  roundTheBoardItem,
  playLegs,
  storedMatch,
} from './fakes';

/*
 * The handler end to end with real services over in-memory fakes, driven by payload 2.0 events. Ports the local and
 * restore cases of MatchAuthorizationIntegrationTest and UserControllerIntegrationTest.
 */

let matches: FakeMatchRepository;
let publisher: FakePublisher;
let users: FakeUserRepository;
let userInfo: FakeUserInfoClient;
let history: FakeMatchHistoryRepository;
let roundTheBoard: FakeRoundTheBoardPublisher;
let roundTheBoardHistory: FakeRoundTheBoardHistoryRepository;
let bobs27History: FakeBobs27HistoryRepository;
let finish121History: FakeFinish121HistoryRepository;
let cricketHistory: FakeCricketHistoryRepository;
let handler: ReturnType<typeof createHandler>;
/** What deleting an account did, in order, and whether its history takes another request. */
let deleted: string[];
let isMoreHistory: boolean;
let minutes = 0;

beforeEach(() => {
  matches = new FakeMatchRepository();
  publisher = new FakePublisher();
  users = new FakeUserRepository();
  userInfo = new FakeUserInfoClient({ email: 'alice@example.com', name: 'Alice' });
  history = new FakeMatchHistoryRepository();
  roundTheBoard = new FakeRoundTheBoardPublisher();
  roundTheBoardHistory = new FakeRoundTheBoardHistoryRepository();
  bobs27History = new FakeBobs27HistoryRepository();
  finish121History = new FakeFinish121HistoryRepository();
  cricketHistory = new FakeCricketHistoryRepository();
  deleted = [];
  isMoreHistory = false;
  handler = createHandler({
    matchService: new MatchService(matches, publisher, () => 'new-match-id'),
    userService: new UserService(users, userInfo),
    accountDeletionService: new AccountDeletionService(
      [
        {
          deleteSome: async (subject) => {
            deleted.push(`history ${subject}`);
            return isMoreHistory;
          },
        },
      ],
      users,
      { delete: async (username) => void deleted.push(`sign-in ${username}`) },
      // Each look at the clock is a minute later, so there's time for one batch.
      () => (minutes += 60_000),
    ),
    matchHistoryService: new MatchHistoryService(history),
    roundTheBoardService: new RoundTheBoardService(roundTheBoard),
    roundTheBoardHistoryService: new RoundTheBoardHistoryService(roundTheBoardHistory),
    bobs27Service: new Bobs27Service(roundTheBoard),
    bobs27HistoryService: new Bobs27HistoryService(bobs27History),
    finish121Service: new Finish121Service(roundTheBoard),
    finish121HistoryService: new Finish121HistoryService(finish121History),
    cricketService: new CricketService(roundTheBoard),
    cricketHistoryService: new CricketHistoryService(cricketHistory),
  });
});

function call(method: string, path: string, options?: EventOptions): Promise<HttpResponse> {
  return handler(apiEvent(method, path, options));
}

function bodyOf(response: HttpResponse): any {
  return JSON.parse(response.body!);
}

describe('routing and auth', () => {
  it('returns 404 for an unknown route or method', async () => {
    for (const [method, path] of [
      ['GET', '/match/remote/configure'],
      ['GET', '/sse/subscribe'],
      ['GET', '/remote/users'],
      ['DELETE', '/user/me/profile'],
      ['GET', '/match/local/configure'],
      ['GET', '/user/me/'],
      // tournament-service's.
      ['GET', '/tournaments'],
    ]) {
      const response = await call(method!, path!);
      expect(response.statusCode, `${method} ${path}`).toBe(404);
      expect(bodyOf(response)).toEqual({ message: 'Not Found' });
    }
  });

  it('returns 401, before routing, without an authorizer context or with an ID token', async () => {
    users.users.set('alice', { idpSubject: 'alice', email: null, name: null, location: null, roles: null, lifetimeStats: null, tournamentEmails: true });

    expect((await call('GET', '/user/me', { subject: null })).statusCode).toBe(401);
    expect((await call('GET', '/nowhere', { subject: null })).statusCode).toBe(401);
    const idToken = await call('GET', '/user/me', { claims: { token_use: 'id' } });
    expect(idToken.statusCode).toBe(401);
    expect(bodyOf(idToken)).toEqual({ message: 'Unauthorized' });
    expect(users.findByIdCalls).toBe(0);
  });

  it('returns 400 for a path parameter that is not valid URL encoding', async () => {
    const response = await call('GET', '/match/restore/%E0%A4%A');

    expect(response.statusCode).toBe(400);
    expect(bodyOf(response)).toEqual({ message: 'Bad Request' });
  });

  it('accepts the Lambda context, for the request ID in the logs', async () => {
    const context = { awsRequestId: 'request-1', functionName: 'match-engine' } as Context;

    expect((await handler(apiEvent('GET', '/user/me/lifetimeStats'), context)).statusCode).toBe(200);
  });

  it('returns 500 with no detail on an unexpected error', async () => {
    matches.findById = async () => {
      throw new Error('dynamodb unavailable at 10.0.0.1');
    };

    const response = await call('GET', '/match/restore/m1');

    expect(response.statusCode).toBe(500);
    expect(bodyOf(response)).toEqual({ message: 'Internal Server Error' });
  });
});

describe('POST /match/local/configure', () => {
  it('returns 201 with the bare matchId as text, and takes the initiator from the token', async () => {
    const response = await call('POST', '/match/local/configure', {
      body: { ...fixtureJson('configure-request.json'), initiatorUserSubject: 'mallory' },
    });

    expect(response.statusCode).toBe(201);
    expect(response.headers!['content-type']).toBe('text/plain;charset=UTF-8');
    expect(response.body).toBe('new-match-id');
    expect(matches.saved[0]!.initiatorUserMatchState.subject).toBe('alice');
  });

  it('accepts a base64-encoded body', async () => {
    const response = await call('POST', '/match/local/configure', { body: fixtureText('configure-request.json'), base64: true });

    expect(response.statusCode).toBe(201);
  });

  it.each([
    ['no body', undefined],
    ['malformed JSON', '{"initiatorUserName":'],
    ['the removed AI game mode', { ...fixtureJson('configure-request.json'), gameMode: 'AI' }],
  ])('returns 400 for %s', async (_, body) => {
    expect((await call('POST', '/match/local/configure', { body })).statusCode).toBe(400);
    expect(matches.saved).toEqual([]);
  });
});

describe('PUT /match/local/{matchId}/updateState', () => {
  beforeEach(() => matches.matches.set('m1', storedMatch()));

  it("accepts the UI's body, with bestLeg null and the old aiLevel key, and returns 204", async () => {
    const response = await call('PUT', '/match/local/m1/updateState', { body: fixtureText('ui-update.json') });

    expect(response.statusCode).toBe(204);
    expect(response.body).toBeUndefined();
    expect(matches.saved[0]!.initiatorUserMatchState).toMatchObject({ bestLeg: 0, oneHundredCount: 1 });
    expect(matches.saved[0]).not.toHaveProperty('aiLevel');
  });

  it('publishes a completed match', async () => {
    const body = fixtureJson('ui-update.json');
    playLegs(body, 2, 1, 'COMPLETED');

    expect((await call('PUT', '/match/local/m1/updateState', { body })).statusCode).toBe(204);
    expect(publisher.published).toHaveLength(1);
  });

  it('returns 500 if the completed match could not be published, so the UI sends it again', async () => {
    const body = fixtureJson('ui-update.json');
    playLegs(body, 2, 1, 'COMPLETED');
    publisher.failWith = new Error('queue unavailable');

    expect((await call('PUT', '/match/local/m1/updateState', { body })).statusCode).toBe(500);
    publisher.failWith = undefined;
    expect((await call('PUT', '/match/local/m1/updateState', { body })).statusCode).toBe(204);
    expect(publisher.published).toHaveLength(1);
  });

  it('returns 409 for an update with fewer legs played than stored', async () => {
    matches.matches.set('m1', storedMatch((json) => (json.initiatorUserMatchState.legsWon = 1)));

    const response = await call('PUT', '/match/local/m1/updateState', { body: fixtureText('ui-update.json') });

    expect(response.statusCode).toBe(409);
    expect(JSON.parse(response.body!)).toEqual({ message: 'Conflict' });
    expect(matches.saved).toEqual([]);
  });

  it('returns 400 for claimed stats no real match could have', async () => {
    const body = fixtureJson('ui-update.json');
    playLegs(body, 2, 0, 'COMPLETED');
    body.initiatorUserMatchState.highestCheckout = 501;

    const response = await call('PUT', '/match/local/m1/updateState', { body });

    expect(response.statusCode).toBe(400);
    expect(matches.saved).toEqual([]);
    expect(publisher.published).toEqual([]);
  });

  it("returns 403 on someone else's match", async () => {
    const response = await call('PUT', '/match/local/m1/updateState', { subject: 'mallory', body: fixtureText('ui-update.json') });

    expect(response.statusCode).toBe(403);
    expect(matches.saved).toEqual([]);
  });

  it.each([
    ['change the players', (json: Record<string, any>) => (json.initiatorUserMatchState.subject = 'mallory')],
    ['target another match through the body', (json: Record<string, any>) => (json.matchId = 'someone-elses-match')],
  ])('returns 400 for an update that tries to %s', async (_, change) => {
    const body = fixtureJson('ui-update.json');
    change(body);

    expect((await call('PUT', '/match/local/m1/updateState', { body })).statusCode).toBe(400);
    expect(matches.saved).toEqual([]);
  });

  it('returns 404 for an unknown match', async () => {
    const body = fixtureJson('ui-update.json');
    body.matchId = 'missing';

    expect((await call('PUT', '/match/local/missing/updateState', { body })).statusCode).toBe(404);
  });

  it('URL-decodes the matchId', async () => {
    matches.matches.set('a b', storedMatch((json) => (json.matchId = 'a b')));
    const body = fixtureJson('ui-update.json');
    body.matchId = 'a b';

    expect((await call('PUT', '/match/local/a%20b/updateState', { body })).statusCode).toBe(204);
  });
});

describe('GET /match/restore/{matchId}', () => {
  beforeEach(() => matches.matches.set('m1', storedMatch()));

  it('returns the match to its initiator', async () => {
    const response = await call('GET', '/match/restore/m1');

    expect(response.statusCode).toBe(200);
    expect(response.headers!['content-type']).toBe('application/json');
    expect(bodyOf(response)).toEqual(fixtureJson('stored-match.json'));
  });

  it("returns 403 on someone else's match, including to the placeholder second player", async () => {
    expect((await call('GET', '/match/restore/m1', { subject: 'mallory' })).statusCode).toBe(403);
    expect((await call('GET', '/match/restore/m1', { subject: 'user2_subject' })).statusCode).toBe(403);
  });

  it('returns 404 for an unknown match', async () => {
    expect((await call('GET', '/match/restore/missing')).statusCode).toBe(404);
  });
});

describe('/user/me', () => {
  it('GET returns 404 before registration and never creates; PUT then registers and returns the user', async () => {
    expect((await call('GET', '/user/me')).statusCode).toBe(404);
    expect(users.created).toEqual([]);

    for (let i = 0; i < 2; i++) {
      const response = await call('PUT', '/user/me', { token: 'token-a' });
      expect(response.statusCode).toBe(200);
      expect(bodyOf(response)).toEqual({
        idpSubject: 'alice',
        email: 'alice@example.com',
        name: 'Alice',
        location: null,
        roles: ['ROLE_USER'],
        lifetimeStats: null,
        tournamentEmails: true,
      });
    }
    expect(userInfo.tokens).toEqual(['token-a']); // called exactly once, with the caller's token
    expect(users.created).toHaveLength(1);

    expect((await call('GET', '/user/me')).statusCode).toBe(200);
  });

  it('GET returns the stored user in the Java shape: nulls for missing fields, no version', async () => {
    users.users.set('alice', {
      idpSubject: 'alice',
      email: 'alice@example.com',
      name: 'Alice',
      location: null,
      roles: ['ROLE_USER'],
      lifetimeStats: null,
      tournamentEmails: true,
    });

    const response = await call('GET', '/user/me');

    expect(response.statusCode).toBe(200);
    const body = bodyOf(response);
    expect(Object.keys(body)).toEqual(['idpSubject', 'email', 'name', 'location', 'roles', 'lifetimeStats', 'tournamentEmails']);
    expect(body.location).toBeNull();
    expect(body).not.toHaveProperty('version');
  });

  it('PUT returns 500 and creates nothing when userInfo fails', async () => {
    userInfo.info = undefined;

    expect((await call('PUT', '/user/me')).statusCode).toBe(500);
    expect(users.created).toEqual([]);
  });
});

describe('DELETE /user/me', () => {
  const claims = { username: 'google_1' };

  it("deletes the token's user, with their history and sign-in, and returns 204; again, the same", async () => {
    await call('PUT', '/user/me');
    await call('PUT', '/user/me', { subject: 'bob' });

    for (let i = 0; i < 2; i++) {
      const response = await call('DELETE', '/user/me', { claims });
      expect(response.statusCode).toBe(204);
      expect(response.body ?? '').toBe('');
    }

    expect(deleted).toEqual(['history alice', 'sign-in google_1', 'history alice', 'sign-in google_1']);
    expect([...users.users.keys()]).toEqual(['bob']);
  });

  it('returns 202, keeping the user, while there is more history to delete', async () => {
    await call('PUT', '/user/me');
    isMoreHistory = true;

    expect((await call('DELETE', '/user/me', { claims })).statusCode).toBe(202);

    expect(deleted).toEqual(['history alice']);
    expect(users.users.has('alice')).toBe(true);
  });

  it.each([undefined, ''])('deletes nothing for a token whose username is %j', async (username) => {
    await call('PUT', '/user/me');

    const response = await call('DELETE', '/user/me', username === undefined ? {} : { claims: { username } });

    expect(response.statusCode).toBe(500);
    expect(deleted).toEqual([]);
    expect(users.users.has('alice')).toBe(true);
  });
});

describe('PUT /user/me/profile', () => {
  it("changes only the token's user's name and location, and returns 204", async () => {
    users.users.set('alice', {
      idpSubject: 'alice',
      email: 'alice@example.com',
      name: 'Alice',
      location: null,
      roles: ['ROLE_USER'],
      lifetimeStats: { ...EMPTY_LIFETIME_STATS, gamesPlayed: 2 },
      tournamentEmails: true,
    });

    const response = await call('PUT', '/user/me/profile', {
      body: { name: 'New Name', location: 'GB', idpSubject: 'user-b', email: 'x@example.com', roles: ['ROLE_ADMIN'] },
    });

    expect(response.statusCode).toBe(204);
    expect(users.users.get('alice')).toEqual({
      idpSubject: 'alice',
      email: 'alice@example.com',
      name: 'New Name',
      location: 'GB',
      roles: ['ROLE_USER'],
      lifetimeStats: { ...EMPTY_LIFETIME_STATS, gamesPlayed: 2 },
      tournamentEmails: true,
    });
    expect(users.users.has('user-b')).toBe(false);
  });

  it('returns 404 for an unregistered user', async () => {
    expect((await call('PUT', '/user/me/profile', { body: { name: 'New Name', location: 'GB' } })).statusCode).toBe(404);
  });
});

describe('PUT /user/me/tournamentEmails', () => {
  it("turns them off and on for the token's user, and returns 204", async () => {
    users.users.set('alice', { idpSubject: 'alice', email: null, name: 'Alice', location: null, roles: null, lifetimeStats: null, tournamentEmails: true });
    for (const isOn of [false, true]) {
      expect((await call('PUT', '/user/me/tournamentEmails', { body: { isOn } })).statusCode).toBe(204);
      expect(bodyOf(await call('GET', '/user/me'))).toMatchObject({ name: 'Alice', tournamentEmails: isOn });
    }
  });

  it('returns 404 for an unregistered user, and 400 if it says neither', async () => {
    expect((await call('PUT', '/user/me/tournamentEmails', { body: { isOn: false } })).statusCode).toBe(404);
    expect((await call('PUT', '/user/me/tournamentEmails', { body: {} })).statusCode).toBe(400);
  });
});

describe('GET /user/me/lifetimeStats', () => {
  it("returns the token's user's stats", async () => {
    const stats = {
      gamesPlayed: 1,
      gamesWon: 1,
      highestCheckout: 100,
      bestLeg: 11,
      oneHundredPlusScores: 2,
      oneHundredFortyPlusScores: 1,
      oneHundredEightyScores: 0,
      numberOfDartsThrown: 11,
      totalScore: 501,
      firstNineScore: 420,
      firstNineDartsThrown: 9,
      dartsAtDouble: 3,
      doublesHit: 1,
    };
    users.users.set('alice', { idpSubject: 'alice', email: null, name: null, location: null, roles: null, lifetimeStats: stats, tournamentEmails: true });
    users.users.set('bob', { idpSubject: 'bob', email: null, name: null, location: null, roles: null, lifetimeStats: null, tournamentEmails: true });

    const response = await call('GET', '/user/me/lifetimeStats');

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)).toEqual(stats);
    expect(bodyOf(await call('GET', '/user/me/lifetimeStats', { subject: 'bob' }))).toEqual(EMPTY_LIFETIME_STATS);
  });
});

describe('GET /user/me/matches', () => {
  it("returns the caller's matches, newest first, as JSON, with no cursor when that's all of them", async () => {
    await history.seed(historyItem('m1', '2026-12-01T10:00:00.000Z'));
    await history.seed(historyItem('m2', '2026-12-02T10:00:00.000Z'));
    await history.seed(historyItem('m3', '2026-12-03T10:00:00.000Z', () => {}, 'bob'));

    const response = await call('GET', '/user/me/matches');

    expect(response.statusCode).toBe(200);
    expect(response.headers!['content-type']).toBe('application/json');
    const body = bodyOf(response);
    expect(body.matches.map((match: { matchId: string }) => match.matchId)).toEqual(['m2', 'm1']);
    expect(body.matches[0]).toEqual({
      matchId: 'm2',
      completedAt: '2026-12-02T10:00:00.000Z',
      ...historyItem('m2', '2026-12-02T10:00:00.000Z').summary,
    });
    expect(body.nextCursor).toBeNull();
  });

  it('pages through with the cursor it hands out', async () => {
    for (let i = 10; i < 35; i++) {
      await history.seed(historyItem(`m${i}`, `2026-12-01T10:${i}:00.000Z`));
    }

    const first = bodyOf(await call('GET', '/user/me/matches'));
    const second = bodyOf(await call('GET', '/user/me/matches', { query: { cursor: first.nextCursor } }));

    expect(first.matches).toHaveLength(20);
    expect(first.matches[0].matchId).toBe('m34');
    expect(second.matches.map((match: { matchId: string }) => match.matchId)).toEqual(['m14', 'm13', 'm12', 'm11', 'm10']);
    expect(second.nextCursor).toBeNull();
  });

  it('is a 400 for a cursor it never handed out', async () => {
    expect((await call('GET', '/user/me/matches', { query: { cursor: 'not-a-cursor' } })).statusCode).toBe(400);
  });

  it('is empty for a player with no completed matches', async () => {
    expect(bodyOf(await call('GET', '/user/me/matches'))).toEqual({ matches: [], nextCursor: null });
  });
});

describe('GET /user/me/matches/{matchId}', () => {
  it("returns one of the caller's matches with its legs", async () => {
    const item = historyItem('m1', '2026-12-01T10:00:00.000Z');
    await history.seed(item);

    const response = await call('GET', '/user/me/matches/m1');

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)).toEqual({ matchId: 'm1', completedAt: item.completedAt, ...item.summary, legs: item.legs });
  });

  it("is a 404 for an unknown match, and for someone else's", async () => {
    await history.seed(historyItem('m1', '2026-12-01T10:00:00.000Z', () => {}, 'bob'));

    expect((await call('GET', '/user/me/matches/missing')).statusCode).toBe(404);
    expect((await call('GET', '/user/me/matches/m1')).statusCode).toBe(404);
    expect((await call('GET', '/user/me/matches/m1', { subject: 'bob' })).statusCode).toBe(200);
  });
});

describe('POST /practice/roundTheBoard', () => {
  const GAME = {
    gameId: '3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c',
    dartsPerDouble: [3, 1, 5, 2, 4, 6, 1, 2, 8, 3, 2, 7, 1, 4, 3, 9, 2, 5, 3, 10],
  };

  it("publishes the caller's finished game and answers 202 with no body", async () => {
    const response = await call('POST', '/practice/roundTheBoard', { body: GAME });

    expect(response.statusCode).toBe(202);
    expect(response.body).toBeUndefined();
    expect(roundTheBoard.published).toEqual([{ idpSubject: 'alice', ...GAME }]);
  });

  it('takes the player from the token, never from the body', async () => {
    await call('POST', '/practice/roundTheBoard', { subject: 'bob', body: { ...GAME, idpSubject: 'alice' } });

    expect(roundTheBoard.published).toEqual([{ idpSubject: 'bob', ...GAME }]);
  });

  it.each<[string, unknown]>([
    ['no body', undefined],
    ['19 doubles', { ...GAME, dartsPerDouble: GAME.dartsPerDouble.slice(1) }],
    ['a double with 101 darts', { ...GAME, dartsPerDouble: [...GAME.dartsPerDouble.slice(1), 101] }],
    ['a gameId that is not a UUID', { ...GAME, gameId: 'game-1' }],
  ])('answers 400 for %s, publishing nothing', async (_, body) => {
    const response = await call('POST', '/practice/roundTheBoard', { body });

    expect(response.statusCode).toBe(400);
    expect(roundTheBoard.published).toEqual([]);
  });

  it('answers 500 when the queue is unavailable, so the UI keeps the game and sends it again', async () => {
    roundTheBoard.failWith = new Error('queue unavailable');

    const response = await call('POST', '/practice/roundTheBoard', { body: GAME });

    expect(response.statusCode).toBe(500);
  });
});

describe('GET /practice/roundTheBoard/history', () => {
  it("lists the caller's games, newest first, and pages with the cursor", async () => {
    for (let i = 0; i < 21; i++) {
      await roundTheBoardHistory.seed(roundTheBoardItem(`g${i}`, `2026-12-01T10:${String(i).padStart(2, '0')}:00.000Z`));
    }
    await roundTheBoardHistory.seed(roundTheBoardItem('g-bob', '2026-12-02T10:00:00.000Z', 'bob'));

    const first = await call('GET', '/practice/roundTheBoard/history');
    expect(first.statusCode).toBe(200);
    const page = bodyOf(first);
    expect(page.games).toHaveLength(20);
    expect(page.games[0]).toEqual({
      gameId: 'g20',
      completedAt: '2026-12-01T10:20:00.000Z',
      totalDarts: 20,
      dartsPerDouble: Array(20).fill(1),
    });

    const second = bodyOf(await call('GET', '/practice/roundTheBoard/history', { query: { cursor: page.nextCursor } }));
    expect(second).toEqual({ games: [expect.objectContaining({ gameId: 'g0' })], nextCursor: null, bestTotalDarts: null });
  });

  it('answers 400 for a cursor it did not hand out', async () => {
    const response = await call('GET', '/practice/roundTheBoard/history', { query: { cursor: 'nonsense' } });

    expect(response.statusCode).toBe(400);
  });
});

describe('POST /practice/bobs27', () => {
  const GAME = { gameId: '7c1d9e2f-3a4b-4c5d-8e6f-0a1b2c3d4e5f', hitsPerDouble: [0, 0, 0, 0, 0] };

  it("publishes the finished game as the caller's, whatever the body says, and answers 202 with no body", async () => {
    const response = await call('POST', '/practice/bobs27', { body: { ...GAME, idpSubject: 'bob', score: 1437 } });

    expect(response.statusCode).toBe(202);
    expect(response.body).toBeUndefined();
    expect(roundTheBoard.published).toEqual([{ game: 'bobs27', idpSubject: 'alice', ...GAME }]);
  });

  it.each<[string, unknown]>([
    ['no body', undefined],
    ['a game that is not finished', { ...GAME, hitsPerDouble: [0, 0, 0, 0] }],
    ['a gameId that is not a UUID', { ...GAME, gameId: 'game-1' }],
  ])('answers 400 for %s, publishing nothing', async (_, body) => {
    expect((await call('POST', '/practice/bobs27', { body })).statusCode).toBe(400);
    expect(roundTheBoard.published).toEqual([]);
  });

  it('answers 500 when the queue is unavailable, so the UI keeps the game and sends it again', async () => {
    roundTheBoard.failWith = new Error('queue unavailable');

    expect((await call('POST', '/practice/bobs27', { body: GAME })).statusCode).toBe(500);
  });
});

describe('GET /practice/bobs27/history', () => {
  it("lists only the caller's games, newest first, with their best, and pages with the cursor", async () => {
    for (let i = 0; i < 21; i++) {
      await bobs27History.seed(bobs27Item(`g${i}`, `2026-12-01T10:${String(i).padStart(2, '0')}:00.000Z`));
    }
    await bobs27History.seed(bobs27Item('g-bob', '2026-12-02T10:00:00.000Z', 'bob'));
    await bobs27History.seed(bobs27Best(187));

    const page = bodyOf(await call('GET', '/practice/bobs27/history'));
    expect(page.games).toHaveLength(20);
    expect(page.games[0]).toEqual({
      gameId: 'g20',
      completedAt: '2026-12-01T10:20:00.000Z',
      score: -3,
      hitsPerDouble: [0, 0, 0, 0, 0],
    });

    const second = bodyOf(await call('GET', '/practice/bobs27/history', { query: { cursor: page.nextCursor } }));
    expect(second).toEqual({ games: [expect.objectContaining({ gameId: 'g0' })], nextCursor: null, bestScore: 187 });
  });

  it('answers 400 for a cursor it did not hand out', async () => {
    expect((await call('GET', '/practice/bobs27/history', { query: { cursor: 'nonsense' } })).statusCode).toBe(400);
  });
});

describe('POST /practice/finish121', () => {
  const GAME = { gameId: '9e3f1a4b-5c6d-4e7f-8a9b-2c3d4e5f6a7b', attempts: [0, 9, 3] };

  it("publishes the finished game as the caller's, whatever the body says, and answers 202 with no body", async () => {
    const response = await call('POST', '/practice/finish121', { body: { ...GAME, idpSubject: 'bob', highestCheckout: 170 } });

    expect(response.statusCode).toBe(202);
    expect(response.body).toBeUndefined();
    expect(roundTheBoard.published).toEqual([{ game: 'finish121', idpSubject: 'alice', ...GAME }]);
  });

  it.each<[string, unknown]>([
    ['no body', undefined],
    ['an impossible game', { ...GAME, attempts: [...Array(50).fill(6), 0] }],
    ['a gameId that is not a UUID', { ...GAME, gameId: 'game-1' }],
  ])('answers 400 for %s, publishing nothing', async (_, body) => {
    expect((await call('POST', '/practice/finish121', { body })).statusCode).toBe(400);
    expect(roundTheBoard.published).toEqual([]);
  });

  it('answers 500 when the queue is unavailable, so the UI keeps the game and sends it again', async () => {
    roundTheBoard.failWith = new Error('queue unavailable');

    expect((await call('POST', '/practice/finish121', { body: GAME })).statusCode).toBe(500);
  });
});

describe('GET /practice/finish121/history', () => {
  it("lists only the caller's games, newest first, with their best, and pages with the cursor", async () => {
    for (let i = 0; i < 21; i++) {
      await finish121History.seed(finish121Item(`g${i}`, `2026-12-01T10:${String(i).padStart(2, '0')}:00.000Z`));
    }
    await finish121History.seed(finish121Item('g-bob', '2026-12-02T10:00:00.000Z', 'bob'));
    await finish121History.seed(finish121Best({ checkout: 130, attempts: 24 }));

    const page = bodyOf(await call('GET', '/practice/finish121/history'));
    expect(page.games).toHaveLength(20);
    expect(page.games[0]).toEqual({
      gameId: 'g20',
      completedAt: '2026-12-01T10:20:00.000Z',
      highestCheckout: 121,
      attemptsToHighest: 2,
      attempts: [0, 6, 0],
    });

    const second = bodyOf(await call('GET', '/practice/finish121/history', { query: { cursor: page.nextCursor } }));
    expect(second).toEqual({ games: [expect.objectContaining({ gameId: 'g0' })], nextCursor: null, best: { checkout: 130, attempts: 24 } });
  });

  it('answers 400 for a cursor it did not hand out', async () => {
    expect((await call('GET', '/practice/finish121/history', { query: { cursor: 'nonsense' } })).statusCode).toBe(400);
  });
});

describe('POST /practice/cricket', () => {
  const MISSES = ['M', 'M', 'M'];
  const GAME = {
    gameId: '4b8e2f1c-7d3a-4e9b-a5c6-1f2e3d4c5b6a',
    botLevel: 3,
    firstThrower: 'player',
    visits: [['T20', 'T19', 'T18'], MISSES, ['T17', 'T16', 'T15'], MISSES, ['D25', 'S25']],
  };

  it("publishes the finished game as the caller's, whatever the body says, and answers 202 with no body", async () => {
    const response = await call('POST', '/practice/cricket', { body: { ...GAME, idpSubject: 'bob', won: false } });

    expect(response.statusCode).toBe(202);
    expect(response.body).toBeUndefined();
    expect(roundTheBoard.published).toEqual([{ game: 'cricket', idpSubject: 'alice', ...GAME }]);
  });

  it.each<[string, unknown]>([
    ['no body', undefined],
    ['an unfinished game', { ...GAME, visits: GAME.visits.slice(0, -1) }],
    ['level 7', { ...GAME, botLevel: 7 }],
    ['a gameId that is not a UUID', { ...GAME, gameId: 'game-1' }],
  ])('answers 400 for %s, publishing nothing', async (_, body) => {
    expect((await call('POST', '/practice/cricket', { body })).statusCode).toBe(400);
    expect(roundTheBoard.published).toEqual([]);
  });

  it('answers 500 when the queue is unavailable, so the UI keeps the game and sends it again', async () => {
    roundTheBoard.failWith = new Error('queue unavailable');

    expect((await call('POST', '/practice/cricket', { body: GAME })).statusCode).toBe(500);
  });
});

describe('GET /practice/cricket/history', () => {
  it("lists only the caller's games, newest first, with their best, and pages with the cursor", async () => {
    for (let i = 0; i < 21; i++) {
      await cricketHistory.seed(cricketItem(`g${i}`, `2026-12-01T10:${String(i).padStart(2, '0')}:00.000Z`));
    }
    await cricketHistory.seed(cricketItem('g-bob', '2026-12-02T10:00:00.000Z', 'bob'));
    await cricketHistory.seed(cricketBest(788));

    const page = bodyOf(await call('GET', '/practice/cricket/history'));
    expect(page.games).toHaveLength(20);
    const { idpSubject: _, version: __, ...newest } = cricketItem('g20', '2026-12-01T10:20:00.000Z');
    expect(page.games[0]).toEqual(newest);
    expect(page.best).toBe(788);

    const second = bodyOf(await call('GET', '/practice/cricket/history', { query: { cursor: page.nextCursor } }));
    expect(second).toEqual({ games: [expect.objectContaining({ gameId: 'g0' })], nextCursor: null, best: 788 });
  });

  it('answers 400 for a cursor it did not hand out', async () => {
    expect((await call('GET', '/practice/cricket/history', { query: { cursor: 'nonsense' } })).statusCode).toBe(400);
  });
});
