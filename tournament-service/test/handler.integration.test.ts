import type { HttpResponse } from '@dartsy/shared/http';
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { beforeEach, describe, expect, it } from 'vitest';
import { DynamoDbCreatorNames } from '../src/creator-names';
import { createHandler } from '../src/handler';
import { TournamentService } from '../src/tournament';
import { DynamoDbTournamentRepository } from '../src/tournament-repository';
import { useDynamoDbLocal } from './dynamodb-local';
import { type EventOptions, apiEvent } from './events';

/*
 * The handler wired to the real DynamoDB repositories, driven by payload 2.0 events: that the layers fit together
 * against real tables. handler.test.ts covers each endpoint's cases over in-memory fakes.
 */

const dynamo = useDynamoDbLocal();
const ID = '00000000-0000-4000-8000-000000000001';

let usersTable: string;
let handler: ReturnType<typeof createHandler>;

beforeEach(async () => {
  const tables = await dynamo.createTournamentTables();
  usersTable = await dynamo.createTable('users', 'idpSubject');
  handler = createHandler({
    tournamentService: new TournamentService(new DynamoDbTournamentRepository(dynamo.client, tables), () => 0),
    creatorNames: new DynamoDbCreatorNames(dynamo.client, usersTable),
  });
});

function call(method: string, path: string, options?: EventOptions): Promise<HttpResponse> {
  return handler(apiEvent(method, path, options));
}

const bodyOf = (response: HttpResponse) => JSON.parse(response.body!);

async function create(subject: string, change: object = {}) {
  const response = await call('POST', '/tournaments', {
    subject,
    body: {
      tournamentId: ID,
      name: 'Friday Knockout',
      venueName: 'The Crown',
      startsAt: new Date().toISOString(),
      format: { kind: 'fixed', bestOf: 3 },
      players: ['Ann', 'Bob', 'Cat', 'Dan'],
      ...change,
    },
  });
  expect(response.statusCode).toBe(201);
  return bodyOf(response);
}

describe('running a tournament', () => {
  it("is made under the creator's profile name, edited, drawn, takes a result, is listed at its venue, and is deleted", async () => {
    // As match-engine registers a player.
    await dynamo.client.send(
      new PutCommand({ TableName: usersTable, Item: { idpSubject: 'alice', email: 'alice@example.com', name: 'Alice', version: 1 } }),
    );

    expect(await create('alice')).toMatchObject({ creatorName: 'Alice', isCreator: true, version: 1 });
    const list = async (tab: string) => bodyOf(await call('GET', '/tournaments', { query: { tab } })).tournaments;
    expect(await list('upcoming')).toHaveLength(1);
    const edit = { startsAt: new Date(Date.now() - 60_000).toISOString(), players: ['Ann', 'Bob', 'Cat', 'Eve'], expectedVersion: 1 };
    expect((await call('PUT', `/tournaments/${ID}`, { body: edit })).statusCode).toBe(200);
    const draw = await call('POST', `/tournaments/${ID}/draw`, { body: { expectedVersion: 2 } });
    expect(bodyOf(draw)).toMatchObject({ status: 'inProgress', players: [], version: 3 });
    expect(await list('upcoming')).toEqual([]);
    expect(await list('live')).toEqual([expect.objectContaining({ tournamentId: ID, startsAt: edit.startsAt })]);

    const result = { result: { top: 2, bottom: 0 }, expectedVersion: 3 };
    expect((await call('PUT', `/tournaments/${ID}/matches/0`, { body: result })).statusCode).toBe(200);
    expect(bodyOf(await call('GET', `/tournaments/${ID}`, { subject: 'bob' }))).toMatchObject({ version: 4, isCreator: false });
    expect(bodyOf(await call('GET', '/venues/the-crown/tournaments')).tournaments).toHaveLength(1);

    expect((await call('DELETE', `/tournaments/${ID}`)).statusCode).toBe(204);
    expect(await list('live')).toEqual([]);
  });

  it('schedules matches onto boards as it is drawn and played', async () => {
    const matches = (body: any) => body.rounds.flatMap((round: any) => round.matches).map((match: any) => match.schedule);
    expect((await create('alice', { scoring: { startingScore: 501, boardCount: 1 } })).scoring).toEqual({ startingScore: 501, boardCount: 1 });

    const drawn = bodyOf(await call('POST', `/tournaments/${ID}/draw`, { body: { expectedVersion: 1 } }));
    expect(matches(drawn)).toEqual([{ state: 'waiting', board: 1 }, null, null]);
    const held = await call('PUT', `/tournaments/${ID}/matches/0/schedule`, { body: { to: 'hold', expectedVersion: 2 } });
    expect(matches(bodyOf(held))).toEqual([{ state: 'held' }, { state: 'waiting', board: 1 }, null]);
    const two = await call('PUT', `/tournaments/${ID}/boards`, { body: { boardCount: 2, expectedVersion: 3 } });
    expect(bodyOf(two).boards.map((board: any) => board.board)).toEqual([1, 2]);

    const stored = bodyOf(await call('GET', `/tournaments/${ID}`, { subject: 'bob' }));
    expect(matches(stored)).toEqual([{ state: 'held' }, { state: 'waiting', board: 1 }, null]);
    expect(stored.boards).toBeUndefined();
    expect((await call('DELETE', `/tournaments/${ID}`)).statusCode).toBe(204);
  });

  it.each([
    ["isn't registered", undefined],
    ['has no name', { idpSubject: 'alice', email: 'alice@example.com' }],
    ['has a null name', { idpSubject: 'alice', name: null }],
  ])('names a creator who %s', async (_, user) => {
    if (user !== undefined) await dynamo.client.send(new PutCommand({ TableName: usersTable, Item: user }));

    expect((await create('alice')).creatorName).toBe('A Dartsy player');
  });
});
