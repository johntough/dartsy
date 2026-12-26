import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { HttpResponse } from '@dartsy/shared/http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHandler, handler as lambdaHandler } from '../src/handler';
import { LeagueService } from '../src/league-service';
import { type EventOptions, apiEvent } from './events';
import { FakeCreatorNames, FakeLeagueRepository, LEAGUE_ID, SEASON_ID, createLeagueRequest, createSeasonRequest, fixture, uuid } from './fakes';

/*
 * The handler end to end with the real service over in-memory fakes, driven by payload 2.0 events. What every route
 * does (the caller, errors, the request log line) is shared's, tested in shared/test/api-handler.test.ts.
 */

let repository: FakeLeagueRepository;
let creatorNames: FakeCreatorNames;
let handler: ReturnType<typeof createHandler>;

beforeEach(() => {
  repository = new FakeLeagueRepository();
  creatorNames = new FakeCreatorNames();
  creatorNames.names.set('alice', 'Alice');
  const leagueService = new LeagueService(repository, () => uuid(901), () => new Date('2026-12-26T12:00:00.000Z'));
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
    expect(inputs[1].TransactItems.map((item: any) => item.Put.TableName)).toEqual(['leagues', 'leagues', 'leagues']);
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

  it('answers 202 while there is more to delete', async () => {
    await ok('POST', '/leagues', { body: createLeagueRequest() }, 201);
    const leagueService = { delete: async () => false } as unknown as LeagueService;
    const response = await createHandler({ leagueService, creatorNames })(apiEvent('DELETE', LEAGUE));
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
    ['PUT', `${SEASON}/divisions/1/teams/t1`],
  ])('returns 400 for %s %s with a body that makes no sense', async (method, path) => {
    await ok(method, path, { body: { expectedVersion: 'one' } }, 400);
  });
});
