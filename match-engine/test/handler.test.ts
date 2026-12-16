import type { Context } from 'aws-lambda';
import { beforeEach, describe, expect, it } from 'vitest';
import { createHandler } from '../src/handler';
import type { HttpResponse } from '../src/http';
import { MatchHistoryService } from '../src/match-history';
import { MatchService } from '../src/match-service';
import { RoundTheBoardService } from '../src/round-the-board';
import { RoundTheBoardHistoryService } from '../src/round-the-board-history';
import { TournamentService } from '../src/tournament';
import { EMPTY_LIFETIME_STATS } from '../src/user-repository';
import { UserService } from '../src/user-service';
import { type EventOptions, apiEvent } from './events';
import {
  FakeMatchHistoryRepository,
  FakeMatchRepository,
  FakePublisher,
  FakeRoundTheBoardHistoryRepository,
  FakeRoundTheBoardPublisher,
  FakeTournamentRepository,
  FakeUserInfoClient,
  FakeUserRepository,
  fixtureJson,
  fixtureText,
  historyItem,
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
let tournaments: FakeTournamentRepository;
let handler: ReturnType<typeof createHandler>;

beforeEach(() => {
  matches = new FakeMatchRepository();
  publisher = new FakePublisher();
  users = new FakeUserRepository();
  userInfo = new FakeUserInfoClient({ email: 'alice@example.com', name: 'Alice' });
  history = new FakeMatchHistoryRepository();
  roundTheBoard = new FakeRoundTheBoardPublisher();
  roundTheBoardHistory = new FakeRoundTheBoardHistoryRepository();
  tournaments = new FakeTournamentRepository();
  handler = createHandler({
    matchService: new MatchService(matches, publisher, () => 'new-match-id'),
    userService: new UserService(users, userInfo),
    matchHistoryService: new MatchHistoryService(history),
    roundTheBoardService: new RoundTheBoardService(roundTheBoard),
    roundTheBoardHistoryService: new RoundTheBoardHistoryService(roundTheBoardHistory),
    // Keeps the names in the order given, so the draw is known.
    tournamentService: new TournamentService(tournaments, (max) => max - 1, () => new Date('2026-12-16T20:00:00.000Z')),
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
      ['DELETE', '/user/me'],
      ['GET', '/match/local/configure'],
      ['GET', '/user/me/'],
    ]) {
      const response = await call(method!, path!);
      expect(response.statusCode, `${method} ${path}`).toBe(404);
      expect(bodyOf(response)).toEqual({ message: 'Not Found' });
    }
  });

  it('returns 401, before routing, without an authorizer context or with an ID token', async () => {
    users.users.set('alice', { idpSubject: 'alice', email: null, name: null, location: null, roles: null, lifetimeStats: null });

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
    });

    const response = await call('GET', '/user/me');

    expect(response.statusCode).toBe(200);
    const body = bodyOf(response);
    expect(Object.keys(body)).toEqual(['idpSubject', 'email', 'name', 'location', 'roles', 'lifetimeStats']);
    expect(body.location).toBeNull();
    expect(body).not.toHaveProperty('version');
  });

  it('PUT returns 500 and creates nothing when userInfo fails', async () => {
    userInfo.info = undefined;

    expect((await call('PUT', '/user/me')).statusCode).toBe(500);
    expect(users.created).toEqual([]);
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
    });
    expect(users.users.has('user-b')).toBe(false);
  });

  it('returns 404 for an unregistered user', async () => {
    expect((await call('PUT', '/user/me/profile', { body: { name: 'New Name', location: 'GB' } })).statusCode).toBe(404);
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
    users.users.set('alice', { idpSubject: 'alice', email: null, name: null, location: null, roles: null, lifetimeStats: stats });
    users.users.set('bob', { idpSubject: 'bob', email: null, name: null, location: null, roles: null, lifetimeStats: null });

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

describe('tournaments', () => {
  const ID = '00000000-0000-4000-8000-000000000001';
  const CREATE = {
    tournamentId: ID,
    name: 'Friday Knockout',
    venueName: 'The Crown',
    format: { kind: 'fixed', bestOf: 3 },
    players: ['Ann', 'Bob', 'Cat', 'Dan'],
  };

  async function create(): Promise<any> {
    await users.create({ idpSubject: 'alice', email: 'alice@example.com', name: 'Alice', roles: [] });
    const response = await call('POST', '/tournaments', { body: CREATE });
    expect(response.statusCode).toBe(201);
    return bodyOf(response);
  }

  it('POST /tournaments makes the draw, run by the caller under their profile name', async () => {
    const tournament = await create();

    expect(tournament).toMatchObject({ tournamentId: ID, creatorName: 'Alice', isCreator: true, version: 1 });
    expect(tournament.rounds[0].matches.map((match: any) => [match.top, match.bottom])).toEqual([
      ['Ann', 'Bob'],
      ['Cat', 'Dan'],
    ]);
    expect(tournaments.tournaments.get(ID)?.creatorSubject).toBe('alice');
  });

  it('POST /tournaments names a creator with no profile name', async () => {
    const response = await call('POST', '/tournaments', { subject: 'nobody', body: CREATE });

    expect(bodyOf(response).creatorName).toBe('A Dartsy player');
  });

  it('POST /tournaments is a 400 for an invalid tournament', async () => {
    const response = await call('POST', '/tournaments', { body: { ...CREATE, players: ['Ann', 'Bob', 'Cat'] } });

    expect(response.statusCode).toBe(400);
    expect(tournaments.tournaments.size).toBe(0);
  });

  it("GET /tournaments/{tournamentId} shows anyone the tournament, never its creator's subject", async () => {
    await create();

    const response = await call('GET', `/tournaments/${ID}`, { subject: 'bob' });

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)).toMatchObject({ tournamentId: ID, isCreator: false });
    expect(response.body).not.toContain('alice');
    expect((await call('GET', '/tournaments/00000000-0000-4000-8000-000000000009')).statusCode).toBe(404);
  });

  it('PUT .../matches/{matchIndex} records a result for the creator only', async () => {
    await create();
    const body = { result: { top: 2, bottom: 0 }, expectedVersion: 1 };

    expect((await call('PUT', `/tournaments/${ID}/matches/0`, { subject: 'bob', body })).statusCode).toBe(403);
    const response = await call('PUT', `/tournaments/${ID}/matches/0`, { body });
    expect(response.statusCode).toBe(200);
    expect(bodyOf(response).rounds[1].matches[0].top).toBe('Ann');
    expect((await call('PUT', `/tournaments/${ID}/matches/0`, { body })).statusCode).toBe(409);
    expect((await call('PUT', `/tournaments/${ID}/matches/1`, { body: { result: { top: 1 }, expectedVersion: 2 } })).statusCode).toBe(400);
  });

  it('PUT .../players/{line} renames a player for the creator only', async () => {
    await create();

    expect((await call('PUT', `/tournaments/${ID}/players/1`, { subject: 'bob', body: { name: 'Rob', expectedVersion: 1 } })).statusCode).toBe(403);
    const response = await call('PUT', `/tournaments/${ID}/players/1`, { body: { name: 'Rob', expectedVersion: 1 } });
    expect(response.statusCode).toBe(200);
    expect(bodyOf(response).rounds[0].matches[0].bottom).toBe('Rob');
    expect((await call('PUT', `/tournaments/${ID}/players/1`, { body: { name: '', expectedVersion: 2 } })).statusCode).toBe(400);
  });

  it('DELETE /tournaments/{tournamentId} deletes for the creator only', async () => {
    await create();

    expect((await call('DELETE', `/tournaments/${ID}`, { subject: 'bob' })).statusCode).toBe(403);
    const response = await call('DELETE', `/tournaments/${ID}`);
    expect(response.statusCode).toBe(204);
    expect(response.body).toBeUndefined();
    expect((await call('GET', `/tournaments/${ID}`)).statusCode).toBe(404);
  });

  it('GET /tournaments lists every tournament, and with ?q= searches them', async () => {
    await create();

    const list = bodyOf(await call('GET', '/tournaments', { subject: 'bob' }));
    expect(list).toEqual({ tournaments: [expect.objectContaining({ tournamentId: ID, venueName: 'The Crown' })], nextCursor: null });
    expect(bodyOf(await call('GET', '/tournaments', { query: { q: 'friday' } })).tournaments).toHaveLength(1);
    expect(bodyOf(await call('GET', '/tournaments', { query: { q: 'winter' } })).tournaments).toHaveLength(0);
    expect((await call('GET', '/tournaments', { query: { q: 'f' } })).statusCode).toBe(400);
    expect((await call('GET', '/tournaments', { query: { cursor: 'nonsense' } })).statusCode).toBe(400);
    expect((await call('GET', '/tournaments', { query: { q: 'friday', cursor: 'nonsense' } })).statusCode).toBe(400);
  });

  it('GET /venues lists every venue, and GET /venues/{venueKey}/tournaments its tournaments', async () => {
    await create();

    expect(bodyOf(await call('GET', '/venues'))).toEqual({
      venues: [{ venueKey: 'the-crown', displayName: 'The Crown', tournamentCount: 1, lastTournamentAt: '2026-12-16T20:00:00.000Z' }],
    });
    expect(bodyOf(await call('GET', '/venues/the-crown/tournaments')).tournaments).toHaveLength(1);
    expect(bodyOf(await call('GET', '/venues/the-plough/tournaments'))).toEqual({ tournaments: [], nextCursor: null });
    expect((await call('GET', '/venues/the-crown/tournaments', { query: { cursor: 'nonsense' } })).statusCode).toBe(400);
  });
});
