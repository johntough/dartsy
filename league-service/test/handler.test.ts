import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { HttpResponse } from '@dartsy/shared/http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHandler, handler as lambdaHandler } from '../src/handler';
import { LeagueService } from '../src/league-service';
import { type EventOptions, apiEvent } from './events';
import { FakeCreatorNames, FakeLeagueRepository, LEAGUE_ID, SEASON_ID, createLeagueRequest, codeOf, createSeasonRequest, fixture, hashOf, storedCode, uuid } from './fakes';

/*
 * The handler end to end with the real service over in-memory fakes, driven by payload 2.0 events. What every route
 * does (the caller, errors, the request log line) is shared's, tested in shared/test/api-handler.test.ts.
 */

let repository: FakeLeagueRepository;
let creatorNames: FakeCreatorNames;
let handler: ReturnType<typeof createHandler>;

beforeEach(() => {
  repository = new FakeLeagueRepository();
  repository.codes.set(hashOf(1), storedCode());
  creatorNames = new FakeCreatorNames();
  creatorNames.names.set('alice', 'Alice');
  let ids = 901;
  const leagueService = new LeagueService(repository, () => uuid(ids++), () => new Date('2026-12-26T12:00:00.000Z'));
  handler = createHandler({ leagueService, creatorNames });
});

const call = (method: string, path: string, options?: EventOptions): Promise<HttpResponse> => handler(apiEvent(method, path, options));

async function ok(method: string, path: string, options?: EventOptions, status = 200): Promise<any> {
  const response = await call(method, path, options);
  expect(response.statusCode, `${method} ${path}`).toBe(status);
  return response.body === undefined ? undefined : JSON.parse(response.body);
}

const LEAGUE = `/leagues/${LEAGUE_ID}`;
const SEASON = `${LEAGUE}/seasons/${SEASON_ID}`;

describe('routing and auth', () => {
  it("returns 404 for an unknown route, and for match-engine's", async () => {
    await ok('GET', '/leagues/', {}, 404);
    await ok('GET', '/user/me', {}, 404);
  });

  it('returns 401 without an authorizer context or with an ID token', async () => {
    await ok('GET', '/leagues', { subject: null }, 401);
    await ok('GET', '/leagues', { claims: { token_use: 'id' } }, 401);
  });
});

describe("Lambda's own handler", () => {
  it('reads the name from the users table, and stores in the leagues table', async () => {
    const send = vi.spyOn(DynamoDBDocumentClient.prototype, 'send').mockImplementation(async () => ({}));
    const response = await lambdaHandler(apiEvent('POST', '/leagues', { body: createLeagueRequest() }));
    const inputs = send.mock.calls.map(([command]) => command.input as any);
    send.mockRestore();
    expect(response.statusCode).toBe(201);
    expect(inputs[0]).toMatchObject({ TableName: 'users', Key: { idpSubject: 'alice' } });
    expect(inputs[1].TransactItems.map((item: any) => (item.Put ?? item.Update).TableName)).toEqual(Array(4).fill('leagues'));
  });
});

describe('leagues', () => {
  it("runs one from creation to deletion, through every route", async () => {
    expect(await ok('GET', '/league-addresses/ewdl')).toEqual({ isFree: true });
    const created = await ok('POST', '/leagues', { body: createLeagueRequest() }, 201);
    expect(created).toMatchObject({ creatorName: 'Alice', role: 'creator', manage: { version: 1 } });
    expect(await ok('GET', '/league-addresses/EWDL')).toEqual({ isFree: false });

    await ok('POST', `${LEAGUE}/seasons`, { body: createSeasonRequest() }, 201);
    await ok('PUT', SEASON, { body: { name: 'Spring', startDate: '2027-01-11', expectedVersion: 2 } });
    for (const division of [1, 2]) {
      const saved = await ok('PUT', `${SEASON}/divisions/${division}/fixtures`, { body: { fixtures: [fixture(1)], expectedVersion: 1 } });
      expect(saved).toMatchObject({ division, fixtures: [fixture(1)], version: 2 });
    }
    const renamed = await ok('PUT', `${SEASON}/divisions/1/teams/t1`, { body: { name: 'Bell', expectedVersion: 2 } });
    expect(renamed.teams[0]).toEqual({ teamId: 't1', name: 'Bell' });

    await ok('GET', '/leagues/ewdl', { subject: 'bob' }, 404);
    await ok('PUT', `${SEASON}/status`, { body: { status: 'live', expectedVersion: 4 } });
    expect(await ok('GET', '/leagues/ewdl', { subject: 'bob' })).toMatchObject({ role: 'viewer', manage: null, currentSeasonId: SEASON_ID });
    expect(await ok('GET', `${SEASON}/divisions/1`, { subject: 'bob' })).toMatchObject({ season: { name: 'Spring', status: 'live' } });
    expect((await ok('GET', '/leagues', { subject: 'bob', query: { list: 'active' } })).leagues).toHaveLength(1);
    expect((await ok('GET', '/leagues', { subject: 'bob', query: { list: 'mine' } })).leagues).toEqual([]);
    await ok('GET', '/leagues', {}, 400);

    await ok('PUT', `${SEASON}/status`, { body: { status: 'draft', expectedVersion: 5 } });
    expect((await ok('DELETE', SEASON)).seasons).toEqual([]);
    const edited = await ok('PUT', LEAGUE, { body: { name: 'New', description: '', address: 'new-ewdl', isPublic: false, expectedVersion: 7 } });
    expect(edited).toMatchObject({ name: 'New', address: 'new-ewdl', isPublic: false });
    expect(await ok('DELETE', LEAGUE, {}, 204)).toBeUndefined();
    await ok('GET', LEAGUE, {}, 404);
  });

  it('POST /league-codes/check says whether a code can be used, and making a league needs one', async () => {
    await ok('POST', '/league-codes/check', { body: { code: codeOf(1) } }, 204);
    await ok('POST', '/league-codes/check', { body: { code: codeOf(2) } }, 404);
    await ok('POST', '/league-codes/check', { body: {} }, 400);
    await ok('POST', '/league-codes/check', { body: { code: '0'.repeat(51) } }, 400);
    await ok('POST', '/leagues', { body: createLeagueRequest({ code: undefined }) }, 400);
    await ok('POST', '/leagues', { body: createLeagueRequest({ code: codeOf(2) }) }, 403);
    await ok('POST', '/leagues', { body: createLeagueRequest() }, 201);
    await ok('POST', '/league-codes/check', { body: { code: codeOf(1) } }, 404);
  });

  it('shows a public league, with its results, to someone not signed in, and nothing else', async () => {
    const signedOut = { subject: null };
    await ok('POST', '/leagues', { body: createLeagueRequest() }, 201);
    await ok('POST', `${LEAGUE}/seasons`, { body: createSeasonRequest() }, 201);
    for (const division of [1, 2]) {
      await ok('PUT', `${SEASON}/divisions/${division}/fixtures`, { body: { fixtures: [fixture(1)], expectedVersion: 1 } });
    }
    await ok('GET', '/public/leagues/ewdl', signedOut, 404);
    await ok('PUT', `${SEASON}/status`, { body: { status: 'live', expectedVersion: 2 } });

    const RESULT = `${SEASON}/divisions/1/fixtures/fixture1/result`;
    const result = { score: { home: 7, away: 5 }, oneEighties: [{ teamId: 't1', player: 'Dave', count: 1 }], checkouts: [], bestLegs: [] };
    await ok('PUT', RESULT, { ...signedOut, body: { result, expectedChangeId: null } }, 401);
    const entered = await ok('PUT', RESULT, { body: { result, expectedChangeId: null } });
    expect(entered.standings[0]).toMatchObject({ teamId: 't1', points: 3 });

    expect(await ok('GET', '/public/leagues/EWDL', signedOut)).toMatchObject({ leagueId: LEAGUE_ID, currentSeasonId: SEASON_ID });
    const shown = await ok('GET', `/public${SEASON}/divisions/1`, signedOut);
    expect(shown.results).toEqual([{ ...result, fixtureId: 'fixture1' }]);
    expect(shown.stats.most180s).toMatchObject([{ player: 'Dave', count: 1 }]);
    // A token changes nothing: these routes never look at one.
    expect(await ok('GET', `/public${SEASON}/divisions/1`)).toEqual(shown);

    for (const path of ['/leagues/ewdl', '/leagues?list=active', `${SEASON}/divisions/1`]) await ok('GET', path, signedOut, 401);

    const { changeId } = entered.results[0].manage;
    expect((await ok('PUT', RESULT, { body: { result: null, expectedChangeId: changeId } })).results).toEqual([]);
  });

  it('makes a play-off between divisions once a season has finished, shows it to anyone, and deletes it', async () => {
    await ok('POST', '/leagues', { body: createLeagueRequest() }, 201);
    await ok('POST', `${LEAGUE}/seasons`, { body: createSeasonRequest() }, 201);
    for (const division of [1, 2]) {
      await ok('PUT', `${SEASON}/divisions/${division}/fixtures`, { body: { fixtures: [fixture(1)], expectedVersion: 1 } });
    }
    await ok('PUT', `${SEASON}/status`, { body: { status: 'live', expectedVersion: 2 } });
    const body = { title: 'Promotion', date: '2027-05-03', bestOf: 11, homeId: '1/t3', awayId: '2/t1', result: null, expectedChangeId: null };
    const PLAY_OFF = `${SEASON}/divisions/1/play-offs/playoff1`;
    await ok('PUT', PLAY_OFF, { body }, 409);
    await ok('PUT', `${SEASON}/status`, { body: { status: 'complete', expectedVersion: 3 } });
    await ok('PUT', PLAY_OFF, { subject: null, body }, 401);
    await ok('PUT', `${SEASON}/divisions/1/play-offs/too-long-an-id`, { body }, 400);
    expect((await ok('PUT', PLAY_OFF, { body })).playOffs).toMatchObject([{ title: 'Promotion', away: { name: 'Railway' } }]);
    expect((await ok('GET', `/public${SEASON}/divisions/2`, { subject: null })).playOffs).toHaveLength(1);
    expect((await ok('DELETE', PLAY_OFF)).playOffs).toEqual([]);
  });

  it('answers a private, a draft and an unknown league the same, to someone not signed in', async () => {
    const bodies: HttpResponse[] = [];
    await ok('POST', '/leagues', { body: createLeagueRequest() }, 201);
    const ask = async (path: string) => bodies.push(await call('GET', path, { subject: null }));
    await ask('/public/leagues/ewdl');
    repository.leagues.get(LEAGUE_ID)!.seasons = [{ seasonId: SEASON_ID, name: '2027', startDate: '2027-01-04', status: 'live', divisionCount: 2, teamCount: 5 }];
    repository.leagues.get(LEAGUE_ID)!.isPublic = false;
    for (const path of ['ewdl', LEAGUE_ID, 'nobody', `${LEAGUE_ID}/seasons/${SEASON_ID}/divisions/1`]) await ask(`/public/leagues/${path}`);
    expect(new Set(bodies.map((response) => JSON.stringify(response))).size).toBe(1);
    expect(bodies[0]!.statusCode).toBe(404);
  });

  it('invites an administrator, who accepts, and leaves', async () => {
    creatorNames.names.set('bob', 'Bob');
    const bob = { subject: 'bob' };
    await ok('POST', '/leagues', { body: createLeagueRequest() }, 201);
    const invited = await ok('POST', `${LEAGUE}/invitations`, {}, 201);
    const { code } = invited;
    expect(invited.league.manage.invitations).toHaveLength(1);
    const check = () => ok('POST', '/league-invitations/check', { ...bob, body: { code } });
    expect(await check()).toEqual({ name: 'East Leeds Darts', address: 'ewdl', isAdministrator: false });
    const joined = await ok('POST', '/league-invitations/accept', { ...bob, body: { code } });
    const { adminId } = joined.manage.administrators[1];
    expect(joined.manage.administrators[1]).toEqual({ adminId, name: 'Bob', isCreator: false, isYou: true });
    // The league has never gone live, so there's nothing left for them to see.
    expect(await ok('DELETE', `${LEAGUE}/administrators/${adminId}`, bob, 204)).toBeUndefined();

    const again = await ok('POST', `${LEAGUE}/invitations`, {}, 201);
    await ok('POST', '/league-invitations/accept', { subject: 'carol', body: { code: again.code } });
    const [, carol] = (await ok('GET', LEAGUE)).manage.administrators;
    expect(carol.name).toBe('A Dartsy player');
    expect((await ok('DELETE', `${LEAGUE}/administrators/${carol.adminId}`)).manage.administrators).toHaveLength(1);

    const { league } = await ok('POST', `${LEAGUE}/invitations`, {}, 201);
    const [{ invitationId }] = league.manage.invitations;
    expect((await ok('DELETE', `${LEAGUE}/invitations/${invitationId}`)).manage.invitations).toEqual([]);
  });

  it('answers 202 while there is more to delete', async () => {
    await ok('POST', '/leagues', { body: createLeagueRequest() }, 201);
    const leagueService = { delete: async () => false } as unknown as LeagueService;
    const response = await createHandler({ leagueService, creatorNames })(apiEvent('DELETE', LEAGUE));
    expect(response.statusCode).toBe(202);
  });

  it('forgets who runs a league, which stays', async () => {
    await ok('POST', '/leagues', { body: createLeagueRequest() }, 201);
    expect(await ok('POST', '/leagues/forgetMe', {}, 204)).toBeUndefined();
    expect(await ok('GET', '/leagues', { query: { list: 'mine' } })).toEqual({ leagues: [] });

    const leagueService = { forgetAdministrator: async () => false } as unknown as LeagueService;
    const response = await createHandler({ leagueService, creatorNames })(apiEvent('POST', '/leagues/forgetMe'));
    expect(response.statusCode).toBe(202);
  });

  it('names a creator who has no name', async () => {
    expect((await ok('POST', '/leagues', { subject: 'bob', body: createLeagueRequest() }, 201)).creatorName).toBe('A Dartsy player');
  });

  it.each([
    ['POST', '/leagues'],
    ['PUT', LEAGUE],
    ['POST', `${LEAGUE}/seasons`],
    ['PUT', SEASON],
    ['PUT', `${SEASON}/status`],
    ['PUT', `${SEASON}/divisions/1/fixtures`],
    ['PUT', `${SEASON}/divisions/1/fixtures/fixture1/result`],
    ['PUT', `${SEASON}/divisions/1/teams/t1`],
    ['PUT', `${SEASON}/divisions/1/teams/t1/removal`],
    ['PUT', `${SEASON}/divisions/1/play-offs/playoff1`],
    ['POST', '/league-invitations/check'],
    ['POST', '/league-invitations/accept'],
  ])('returns 400 for %s %s with a body that makes no sense', async (method, path) => {
    await ok(method, path, { body: { expectedVersion: 'one' } }, 400);
  });
});
