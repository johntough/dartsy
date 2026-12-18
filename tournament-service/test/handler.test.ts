import type { HttpResponse } from '@dartsy/shared/http';
import { beforeEach, describe, expect, it } from 'vitest';
import { createHandler } from '../src/handler';
import { TournamentService } from '../src/tournament';
import { type EventOptions, apiEvent } from './events';
import { FakeCreatorNames, FakeTournamentRepository } from './fakes';

/*
 * The handler end to end with the real service over in-memory fakes, driven by payload 2.0 events. What every route
 * does (the caller, errors, the request log line) is shared's, tested in shared/test/api-handler.test.ts.
 */

let tournaments: FakeTournamentRepository;
let creatorNames: FakeCreatorNames;
let handler: ReturnType<typeof createHandler>;

beforeEach(() => {
  tournaments = new FakeTournamentRepository();
  creatorNames = new FakeCreatorNames();
  handler = createHandler({
    // Keeps the names in the order given, so the draw is known.
    tournamentService: new TournamentService(tournaments, (max) => max - 1, () => new Date('2026-12-16T20:00:00.000Z')),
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
    format: { kind: 'fixed', bestOf: 3 },
    players: ['Ann', 'Bob', 'Cat', 'Dan'],
  };

  async function create(): Promise<any> {
    creatorNames.names.set('alice', 'Alice');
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

  it('GET /tournaments lists every tournament', async () => {
    await create();

    const list = bodyOf(await call('GET', '/tournaments', { subject: 'bob' }));
    expect(list).toEqual({ tournaments: [expect.objectContaining({ tournamentId: ID, venueName: 'The Crown' })], nextCursor: null });
    expect((await call('GET', '/tournaments', { query: { cursor: 'nonsense' } })).statusCode).toBe(400);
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
