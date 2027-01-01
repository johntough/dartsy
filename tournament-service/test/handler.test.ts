import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { hashCode } from '@dartsy/shared/creation-codes';
import type { HttpResponse } from '@dartsy/shared/http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdministratorService } from '../src/administrator-service';
import { BoardService } from '../src/board-service';
import { createHandler, handler as lambdaHandler } from '../src/handler';
import { RegistrationService } from '../src/registration-service';
import { TournamentService } from '../src/tournament';
import { LiveMatchService } from '../src/tournament-live';
import { TournamentStatsService } from '../src/tournament-stats';
import { type EventOptions, apiEvent } from './events';
import { FakeBoardRepository, FakeCreatorNames, FakeTournamentRepository, RecordingPublisher, groupTournament, groupsPlayed, storedCode } from './fakes';
import { afterLegs } from './played-match';

/*
 * The handler end to end with the real service over in-memory fakes, driven by payload 2.0 events. What every route
 * does (the caller, errors, the request log line) is shared's, tested in shared/test/api-handler.test.ts.
 */

let tournaments: FakeTournamentRepository;
let boards: FakeBoardRepository;
let creatorNames: FakeCreatorNames;
let publisher: RecordingPublisher;
let handler: ReturnType<typeof createHandler>;

beforeEach(() => {
  tournaments = new FakeTournamentRepository();
  tournaments.codes.set(hashCode('T-0000-0000-0001', 'tournament')!, storedCode());
  creatorNames = new FakeCreatorNames();
  boards = new FakeBoardRepository(tournaments);
  publisher = new RecordingPublisher();
  const clock = () => new Date('2026-12-16T20:00:00.000Z');
  handler = createHandler({
    // Keeps the names in the order given, so the draw is known.
    tournamentService: new TournamentService(tournaments, (max) => max - 1, clock, publisher),
    administratorService: new AdministratorService(tournaments, clock),
    registrationService: new RegistrationService(tournaments, async () => {}),
    boardService: new BoardService(tournaments, boards, async () => {}, clock, publisher),
    statsService: new TournamentStatsService(tournaments, boards),
    liveService: new LiveMatchService(tournaments, boards),
    creatorNames,
  });
});

function call(method: string, path: string, options?: EventOptions): Promise<HttpResponse> {
  return handler(apiEvent(method, path, options));
}

function bodyOf(response: HttpResponse): any {
  return JSON.parse(response.body!);
}

describe('routing and auth', () => {
  it("returns 404 for an unknown route, and for match-engine's", async () => {
    expect((await call('GET', '/tournaments/')).statusCode).toBe(404);
    expect((await call('GET', '/user/me')).statusCode).toBe(404);
  });

  it('returns 401 without an authorizer context or with an ID token', async () => {
    expect((await call('GET', '/tournaments', { subject: null })).statusCode).toBe(401);
    expect((await call('GET', '/tournaments', { claims: { token_use: 'id' } })).statusCode).toBe(401);
  });
});

describe('tournaments', () => {
  const ID = '00000000-0000-4000-8000-000000000001';
  const CREATE = {
    tournamentId: ID,
    name: 'Friday Knockout',
    venueName: 'The Crown',
    startsAt: '2026-12-18T19:30:00.000Z',
    format: { kind: 'fixed', bestOf: 3 },
    players: ['Ann', 'Bob', 'Cat', 'Dan'],
    code: 'T-0000-0000-0001',
  };

  it("reads the creator's name from the users table, in Lambda's own handler", async () => {
    const send = vi.spyOn(DynamoDBDocumentClient.prototype, 'send').mockImplementation(async () => ({}));
    const startsAt = new Date(Date.now() + 86_400_000).toISOString();
    const response = await lambdaHandler(apiEvent('POST', '/tournaments', { body: { ...CREATE, startsAt } }));
    const inputs = send.mock.calls.map(([command]) => command.input as any);
    send.mockRestore();
    expect(bodyOf(response).creatorName).toBe('A Dartsy player');
    expect(inputs[0]).toMatchObject({ TableName: 'users', Key: { idpSubject: 'alice' } });
  });

  async function create(): Promise<any> {
    creatorNames.names.set('alice', 'Alice');
    const response = await call('POST', '/tournaments', { body: CREATE });
    expect(response.statusCode).toBe(201);
    return bodyOf(response);
  }

  /** Created and drawn: at version 2. */
  async function draw(): Promise<any> {
    await create();
    const response = await call('POST', `/tournaments/${ID}/draw`, { body: { expectedVersion: 1 } });
    expect(response.statusCode).toBe(200);
    return bodyOf(response);
  }

  it('POST /tournaments stores it undrawn, run by the caller under their profile name', async () => {
    const tournament = await create();

    expect(tournament).toMatchObject({ tournamentId: ID, creatorName: 'Alice', isCreator: true, status: 'upcoming', version: 1 });
    expect(tournament).toMatchObject({ startsAt: CREATE.startsAt, players: CREATE.players, rounds: [] });
    expect(tournaments.tournaments.get(ID)?.creatorSubject).toBe('alice');
  });

  it('POST /tournaments names a creator with no profile name', async () => {
    const response = await call('POST', '/tournaments', { subject: 'nobody', body: CREATE });

    expect(bodyOf(response).creatorName).toBe('A Dartsy player');
  });

  it('POST /tournament-codes/check says whether a code can be used, and POST /tournaments needs one', async () => {
    const check = (body: object) => call('POST', '/tournament-codes/check', { body });

    expect((await check({ code: CREATE.code })).statusCode).toBe(204);
    expect((await check({ code: 'T-0000-0000-0002' })).statusCode).toBe(404);
    expect((await check({})).statusCode).toBe(400);
    expect((await check({ code: '0'.repeat(51) })).statusCode).toBe(400);
    expect((await call('POST', '/tournaments', { body: { ...CREATE, code: undefined } })).statusCode).toBe(400);
    expect((await call('POST', '/tournaments', { body: { ...CREATE, code: 'T-0000-0000-0002' } })).statusCode).toBe(403);
    await create();
    expect((await check({ code: CREATE.code })).statusCode).toBe(404);
  });

  it('POST /tournaments is a 400 for an invalid tournament', async () => {
    for (const change of [{ players: ['Ann', 'Ann'] }, { startsAt: undefined }, { startsAt: '2026-12-01T19:30:00.000Z' }]) {
      expect((await call('POST', '/tournaments', { body: { ...CREATE, ...change } })).statusCode).toBe(400);
    }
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

  it('PUT /tournaments/{tournamentId} changes the start and players for the creator only, until the draw', async () => {
    await create();
    const body = { startsAt: '2026-12-19T19:30:00.000Z', players: ['Ann', 'Bob', 'Cat', 'Dan', 'Eve'], expectedVersion: 1 };

    expect((await call('PUT', `/tournaments/${ID}`, { subject: 'bob', body })).statusCode).toBe(403);
    const response = await call('PUT', `/tournaments/${ID}`, { body });
    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)).toMatchObject({ startsAt: body.startsAt, players: body.players, version: 2 });
    expect((await call('PUT', `/tournaments/${ID}`, { body })).statusCode).toBe(409);
    expect((await call('PUT', `/tournaments/${ID}`, { body: { ...body, players: ['Ann', 'ann'], expectedVersion: 2 } })).statusCode).toBe(400);
    await call('POST', `/tournaments/${ID}/draw`, { body: { expectedVersion: 2 } });
    expect((await call('PUT', `/tournaments/${ID}`, { body: { ...body, expectedVersion: 3 } })).statusCode).toBe(400);
  });

  it('POST .../draw makes the draw for the creator only, once', async () => {
    await create();
    const body = { expectedVersion: 1 };

    expect((await call('POST', `/tournaments/${ID}/draw`, { subject: 'bob', body })).statusCode).toBe(403);
    expect((await call('POST', `/tournaments/${ID}/draw`, { body: {} })).statusCode).toBe(400);
    const response = await call('POST', `/tournaments/${ID}/draw`, { body });
    expect(response.statusCode).toBe(200);
    const drawn = bodyOf(response);
    expect(drawn).toMatchObject({ status: 'inProgress', players: [], version: 2 });
    expect(drawn.rounds[0].matches.map((match: any) => [match.top, match.bottom])).toEqual([
      ['Ann', 'Bob'],
      ['Cat', 'Dan'],
    ]);
    expect((await call('POST', `/tournaments/${ID}/draw`, { body })).statusCode).toBe(409);
  });

  it('PUT .../matches/{matchIndex} records a result for the creator only', async () => {
    await draw();
    const body = { result: { top: 2, bottom: 0 }, expectedVersion: 2 };

    expect((await call('PUT', `/tournaments/${ID}/matches/0`, { subject: 'bob', body })).statusCode).toBe(403);
    const response = await call('PUT', `/tournaments/${ID}/matches/0`, { body });
    expect(response.statusCode).toBe(200);
    expect(bodyOf(response).rounds[1].matches[0].top).toBe('Ann');
    expect((await call('PUT', `/tournaments/${ID}/matches/0`, { body })).statusCode).toBe(409);
    expect((await call('PUT', `/tournaments/${ID}/matches/1`, { body: { result: { top: 1 }, expectedVersion: 3 } })).statusCode).toBe(400);
  });

  it('PUT .../matches/{matchIndex}/schedule and PUT .../boards run the boards, for the creator only', async () => {
    await call('POST', '/tournaments', { body: { ...CREATE, scoring: { startingScore: 501, boardCount: 1 } } });
    await call('POST', `/tournaments/${ID}/draw`, { body: { expectedVersion: 1 } });
    const schedules = (response: HttpResponse) => bodyOf(response).rounds[0].matches.map((match: any) => match.schedule);
    const hold = { to: 'hold', expectedVersion: 2 };
    const boards = { boardCount: 2, expectedVersion: 3 };

    expect((await call('PUT', `/tournaments/${ID}/matches/0/schedule`, { subject: 'bob', body: hold })).statusCode).toBe(403);
    expect((await call('PUT', `/tournaments/${ID}/matches/0/schedule`, { body: { ...hold, to: 'away' } })).statusCode).toBe(400);
    const held = await call('PUT', `/tournaments/${ID}/matches/0/schedule`, { body: hold });
    expect(held.statusCode).toBe(200);
    expect(schedules(held)).toEqual([{ state: 'held' }, { state: 'waiting', board: 1 }]);

    expect((await call('PUT', `/tournaments/${ID}/boards`, { subject: 'bob', body: boards })).statusCode).toBe(403);
    expect((await call('PUT', `/tournaments/${ID}/boards`, { body: { ...boards, boardCount: 9 } })).statusCode).toBe(400);
    const opened = await call('PUT', `/tournaments/${ID}/boards`, { body: boards });
    expect(opened.statusCode).toBe(200);
    expect(bodyOf(opened).scoring).toEqual({ startingScore: 501, boardCount: 2, liveViewing: false });
  });

  describe('scored by devices', () => {
    const device = (token: string, body?: unknown): EventOptions =>
      ({ subject: null, token: null, authorization: `Board ${token}`, ...(body !== undefined && { body }) });

    /** A drawn tournament with a device paired to its one board. */
    async function pairedBoard(liveViewing = false): Promise<string> {
      const scoring = { startingScore: 501, boardCount: 1, ...(liveViewing && { liveViewing }) };
      expect((await call('POST', '/tournaments', { body: { ...CREATE, scoring } })).statusCode).toBe(201);
      await call('POST', `/tournaments/${ID}/draw`, { body: { expectedVersion: 1 } });
      const offered = await call('POST', `/tournaments/${ID}/boards/1/pairing`);
      expect(offered.statusCode).toBe(201);
      const { pairing, expiresAt } = bodyOf(offered);
      expect(expiresAt).toBe('2026-12-16T20:02:00.000Z');
      const paired = await call('POST', '/boards/pair', { subject: null, token: null, body: { pairing } });
      expect(paired.statusCode).toBe(200);
      return bodyOf(paired).token;
    }

    it('pairs a device for the creator only, which then scores matches to their stats', async () => {
      const token = await pairedBoard();
      expect((await call('POST', `/tournaments/${ID}/boards/1/pairing`, { subject: 'bob' })).statusCode).toBe(403);

      expect(bodyOf(await call('GET', '/board', device(token)))).toMatchObject({ state: 'next', board: 1, match: { top: 'Ann', bottom: 'Bob' } });
      expect((await call('POST', '/board/matches/0/start', device(token, { firstThrower: 'Ann' }))).statusCode).toBe(400);
      const started = await call('POST', '/board/matches/0/start', device(token, { firstThrower: 'bottom' }));
      expect(started.statusCode).toBe(200);
      const played = afterLegs(bodyOf(started).matchState, 'top', 'top');
      expect((await call('PUT', '/board/matches/0', device(token, {}))).statusCode).toBe(400);
      expect((await call('GET', `/tournaments/${ID}/matches/0/stats`)).statusCode).toBe(404);
      expect((await call('PUT', '/board/matches/0', device(token, played))).statusCode).toBe(204);

      const stats = await call('GET', `/tournaments/${ID}/matches/0/stats`, { subject: 'bob' });
      expect(stats.statusCode).toBe(200);
      expect(bodyOf(stats)).toMatchObject({ won: true, player: { name: 'Ann' }, opponent: { name: 'Bob' } });
      expect((await call('GET', `/tournaments/${ID}/champion`)).statusCode).toBe(404);
    });

    it('with live viewing, keeps each visit for anyone signed in to watch, and tells them (tournament-live-viewing)', async () => {
      const token = await pairedBoard(true);
      expect(bodyOf(await call('GET', `/tournaments/${ID}/matches/0/live`, { subject: 'bob' }))).toMatchObject({ state: 'waiting', board: 1 });
      const started = await call('POST', '/board/matches/0/start', device(token, { firstThrower: 'top' }));
      const visits = { attempt: Number(bodyOf(started).matchState.matchId.split(':')[2]), legs: { top: 0, bottom: 0 }, seq: 1, starter: 'top' };
      const leg = { top: [{ score: 60, dartsAtDouble: 0 }], bottom: [] };

      expect((await call('PUT', '/board/matches/0/visits', device(token, { ...visits, visits: { top: [], bottom: 3 } }))).statusCode).toBe(400);
      expect((await call('PUT', '/board/matches/0/visits', device(token, { ...visits, visits: leg }))).statusCode).toBe(204);
      expect((await call('PUT', '/board/matches/0/visits', device(token, { ...visits, visits: leg }))).statusCode).toBe(409);
      expect((await call('PUT', '/board/matches/0/visits', { subject: null, token: null, body: { ...visits, seq: 2, visits: leg } })).statusCode).toBe(401);

      const live = await call('GET', `/tournaments/${ID}/matches/0/live`, { subject: 'bob' });
      expect(live.statusCode).toBe(200);
      expect(bodyOf(live)).toMatchObject({ state: 'live', board: 1, seq: 1, currentLeg: { starter: 'top', visits: leg } });
      expect(publisher.types()).toEqual(['started', 'visit']);
      expect((await call('GET', `/tournaments/${ID}/matches/0/live`, { subject: null })).statusCode).toBe(401);
      expect((await call('GET', `/tournaments/${ID}/matches/0/live`, device(token))).statusCode).toBe(401);
    });

    it("is a 404 to watch, or send visits for, a tournament without live viewing", async () => {
      const token = await pairedBoard();
      const started = await call('POST', '/board/matches/0/start', device(token, { firstThrower: 'top' }));
      const attempt = Number(bodyOf(started).matchState.matchId.split(':')[2]);
      const visits = { attempt, legs: { top: 0, bottom: 0 }, seq: 1, starter: 'top', visits: { top: [], bottom: [] } };

      expect((await call('PUT', '/board/matches/0/visits', device(token, visits))).statusCode).toBe(404);
      expect((await call('GET', `/tournaments/${ID}/matches/0/live`)).statusCode).toBe(404);
      expect(publisher.events).toEqual([]);
    });

    it('DELETE .../boards/{board}/pairing cuts the device off, for the creator only', async () => {
      const token = await pairedBoard();

      expect((await call('DELETE', `/tournaments/${ID}/boards/1/pairing`, { subject: 'bob' })).statusCode).toBe(403);
      expect((await call('GET', '/board', device(token))).statusCode).toBe(200);
      expect((await call('DELETE', `/tournaments/${ID}/boards/1/pairing`)).statusCode).toBe(204);
      expect((await call('GET', '/board', device(token))).statusCode).toBe(401);
    });

    it("takes only a board's token on the board routes, and never takes one anywhere else", async () => {
      const token = await pairedBoard();

      for (const [method, path, body] of [
        ['GET', '/board'],
        ['POST', '/board/matches/0/start', { firstThrower: 'top' }],
        ['PUT', '/board/matches/0', afterLegs(bodyOf(await call('POST', '/board/matches/0/start', device(token, { firstThrower: 'top' }))).matchState, 'top')],
        ['PUT', '/board/matches/0/visits', { attempt: 2, legs: { top: 0, bottom: 0 }, seq: 1, starter: 'top', visits: { top: [], bottom: [] } }],
      ] as [string, string, unknown?][]) {
        const sent = body === undefined ? {} : { body };
        expect((await call(method, path, sent)).statusCode, `${path} as a user`).toBe(401);
        expect((await call(method, path, { subject: null, token: null, ...sent })).statusCode, `${path} as nobody`).toBe(401);
      }
      for (const [method, path] of [['GET', `/tournaments/${ID}`], ['DELETE', `/tournaments/${ID}`], ['GET', '/venues']] as const) {
        expect((await call(method, path, device(token))).statusCode).toBe(401);
      }
    });

    it('POST /boards/pair is a 400 without a code, and a 401 for one that is wrong', async () => {
      expect((await call('POST', '/boards/pair', { subject: null, token: null, body: {} })).statusCode).toBe(400);
      expect((await call('POST', '/boards/pair', { subject: null, token: null, body: { pairing: 'x' } })).statusCode).toBe(401);
    });
  });

  it('PUT .../players/{line} renames a player for the creator only', async () => {
    await draw();

    expect((await call('PUT', `/tournaments/${ID}/players/1`, { subject: 'bob', body: { name: 'Rob', expectedVersion: 2 } })).statusCode).toBe(403);
    const response = await call('PUT', `/tournaments/${ID}/players/1`, { body: { name: 'Rob', expectedVersion: 2 } });
    expect(response.statusCode).toBe(200);
    expect(bodyOf(response).rounds[0].matches[0].bottom).toBe('Rob');
    expect((await call('PUT', `/tournaments/${ID}/players/1`, { body: { name: '', expectedVersion: 3 } })).statusCode).toBe(400);
  });

  it("records nearest the bull, chooses a marker and removes a player, for whoever runs a tournament with groups", async () => {
    tournaments.store(groupTournament({ tournamentId: ID }));
    const send = (method: string, path: string, body: object, subject = 'alice') => call(method, `/tournaments/${ID}/${path}`, { subject, body });

    const marked = await send('PUT', 'matches/3/marker', { marker: 'volunteer', expectedVersion: 1 });
    expect(marked.statusCode).toBe(200);
    expect(bodyOf(marked).groupStage.groups[0].matches[0].marker).toEqual({ kind: 'volunteer' });
    const removed = await send('DELETE', 'players/3', { expectedVersion: 2 });
    expect(removed.statusCode).toBe(200);
    expect(bodyOf(removed).groupStage.groups[0].removed).toEqual([{ seat: 3, name: 'Dan' }]);
    for (const [method, path, body] of [['PUT', 'matches/3/marker', { marker: 0 }], ['DELETE', 'players/2', {}], ['PUT', 'groups/1/bull', { seats: [0, 1] }]] as const) {
      expect((await send(method, path, { ...body, expectedVersion: 3 }, 'bob')).statusCode).toBe(403);
      expect((await send(method, path, body)).statusCode).toBe(400);
      expect((await send(method, path, { ...body, expectedVersion: 1 })).statusCode).toBe(409);
    }

    // Ann, Bob and Cat beat each other in a circle.
    const results = groupsPlayed(groupTournament()).with(7, { top: 0, bottom: 2 });
    tournaments.store(groupTournament({ tournamentId: ID, results }));
    const decided = await send('PUT', 'groups/1/bull', { seats: [2, 1, 0], expectedVersion: 1 });
    expect(decided.statusCode).toBe(200);
    expect(bodyOf(decided).rounds[0].matches[0].top).toBe('Cat');
  });

  it('DELETE /tournaments/{tournamentId} deletes for the creator only', async () => {
    await create();

    expect((await call('DELETE', `/tournaments/${ID}`, { subject: 'bob' })).statusCode).toBe(403);
    const response = await call('DELETE', `/tournaments/${ID}`);
    expect(response.statusCode).toBe(204);
    expect(response.body).toBeUndefined();
    expect((await call('GET', `/tournaments/${ID}`)).statusCode).toBe(404);
  });

  it('POST /tournaments/forgetMe leaves the tournaments, run by nobody', async () => {
    await create();

    expect((await call('POST', '/tournaments/forgetMe')).statusCode).toBe(204);

    expect(bodyOf(await call('GET', `/tournaments/${ID}`))).toMatchObject({ creatorName: 'Deleted player', isCreator: false });
  });

  it('POST /tournaments/forgetMe answers 202 while there is more to do', async () => {
    const tournamentService = { forgetPlayer: async () => false } as unknown as TournamentService;
    const forget = createHandler({ tournamentService } as unknown as Parameters<typeof createHandler>[0]);
    expect((await forget(apiEvent('POST', '/tournaments/forgetMe'))).statusCode).toBe(202);
  });

  it('invites an administrator, who accepts under their profile name, helps, and leaves', async () => {
    await create();
    creatorNames.names.set('ben', 'Ben');
    const invited = await call('POST', `/tournaments/${ID}/invitations`);
    expect(invited.statusCode).toBe(201);
    const { code, tournament } = bodyOf(invited);
    expect(tournament.manage.invitations).toHaveLength(1);
    const send = (path: string, subject: string, body: object = { code }) => call('POST', `/tournament-invitations/${path}`, { subject, body });

    expect(bodyOf(await send('check', 'ben'))).toEqual({ tournamentId: ID, name: CREATE.name, isAdministrator: false });
    const accepted = bodyOf(await send('accept', 'ben'));
    expect(accepted.manage.administrators[1]).toMatchObject({ name: 'Ben', isYou: true });
    expect((await send('accept', 'caz')).statusCode).toBe(404);
    expect((await send('check', 'caz', {})).statusCode).toBe(400);
    expect((await send('accept', 'caz', {})).statusCode).toBe(400);
    expect((await call('POST', `/tournaments/${ID}/draw`, { subject: 'ben', body: { expectedVersion: accepted.version } })).statusCode).toBe(200);
    expect((await call('DELETE', `/tournaments/${ID}`, { subject: 'ben' })).statusCode).toBe(403);
    // Nobody else is told who helps.
    expect((await call('GET', `/tournaments/${ID}`, { subject: 'zoe' })).body).not.toContain('Ben');

    const left = await call('DELETE', `/tournaments/${ID}/administrators/${accepted.manage.administrators[1].adminId}`, { subject: 'ben' });
    expect(left.statusCode).toBe(200);
    expect(bodyOf(left).manage).toBeNull();
  });

  it('names an administrator with no profile name, and cancels an invitation', async () => {
    await create();
    const invite = async () => bodyOf(await call('POST', `/tournaments/${ID}/invitations`));
    const accepted = await call('POST', '/tournament-invitations/accept', { subject: 'ben', body: { code: (await invite()).code } });
    expect(bodyOf(accepted).manage.administrators[1].name).toBe('A Dartsy player');

    const [{ invitationId }] = (await invite()).tournament.manage.invitations;
    const cancelled = await call('DELETE', `/tournaments/${ID}/invitations/${invitationId}`);
    expect(bodyOf(cancelled).manage.invitations).toEqual([]);
  });

  it('has players register, be confirmed, taken off and added, and says what each has registered for', async () => {
    expect((await call('POST', '/tournaments', { body: { ...CREATE, players: [], maxPlayers: 4 } })).statusCode).toBe(201);
    const send = async (method: string, path: string, subject: string, body?: object) => {
      const response = await call(method, `/tournaments/${ID}/${path}`, { subject, ...(body !== undefined && { body }) });
      expect(response.statusCode, `${method} ${path}`).toBe(200);
      return bodyOf(response);
    };
    expect((await call('POST', `/tournaments/${ID}/registration`, { subject: 'ben', body: { name: 'Ben' } })).statusCode).toBe(400);
    await send('PUT', 'registration-settings', 'alice', { isOpen: true, maxPlayers: 5 });
    await send('POST', 'registration', 'ben', { name: 'Ben' });
    await send('POST', 'registration', 'caz', { name: 'Caz' });
    await send('DELETE', 'registration', 'caz');
    await send('POST', 'registration', 'dee', { name: 'Dee' });
    const own = async (subject: string) => bodyOf(await call('GET', '/tournament-registrations', { subject })).registrations;
    expect(await own('ben')).toEqual([{ tournamentId: ID, state: 'registered', name: 'Ben' }]);
    expect(await own('caz')).toEqual([]);

    const { lists } = bodyOf(await call('GET', `/tournaments/${ID}`)).registration;
    const [ben, dee] = lists.registered.map((one: { registrationId: string }) => one.registrationId);
    await send('POST', 'registrations/confirm', 'alice', { registrationIds: [ben, dee] });
    await send('POST', `registrations/${ben}/unconfirm`, 'alice');
    await send('DELETE', `registrations/${dee}`, 'alice');
    await send('POST', 'players', 'alice', { names: ['Ann', 'Bob', 'Cat', 'Dan'] });
    await send('POST', 'players/remove', 'alice', { name: 'Ann' });
    await send('POST', 'registrations/confirm', 'alice', { registrationIds: [ben] });
    const shown = bodyOf(await call('GET', `/tournaments/${ID}`, { subject: 'zoe' }));
    expect(shown).toMatchObject({ players: ['Bob', 'Cat', 'Dan', 'Ben'], registration: { registered: [], lists: null } });
    await send('POST', 'draw', 'alice', { expectedVersion: shown.version });
    expect(await own('ben')).toEqual([]);
  });

  it('GET /tournaments lists a tab', async () => {
    await create();

    const list = bodyOf(await call('GET', '/tournaments', { subject: 'bob', query: { tab: 'upcoming' } }));
    expect(list).toEqual({ tournaments: [expect.objectContaining({ tournamentId: ID, venueName: 'The Crown' })], nextCursor: null });
    expect(bodyOf(await call('GET', '/tournaments', { query: { tab: 'live' } })).tournaments).toEqual([]);
    expect((await call('GET', '/tournaments')).statusCode).toBe(400);
    expect((await call('GET', '/tournaments', { query: { tab: 'live', cursor: 'nonsense' } })).statusCode).toBe(400);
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
