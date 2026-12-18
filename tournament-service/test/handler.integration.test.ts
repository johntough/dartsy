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
  const { tournaments, venues } = await dynamo.createTournamentTables();
  usersTable = await dynamo.createTable('users', 'idpSubject');
  handler = createHandler({
    tournamentService: new TournamentService(new DynamoDbTournamentRepository(dynamo.client, tournaments, venues), () => 0),
    creatorNames: new DynamoDbCreatorNames(dynamo.client, usersTable),
  });
});

function call(method: string, path: string, options?: EventOptions): Promise<HttpResponse> {
  return handler(apiEvent(method, path, options));
}

const bodyOf = (response: HttpResponse) => JSON.parse(response.body!);

async function create(subject: string) {
  const response = await call('POST', '/tournaments', {
    subject,
    body: {
      tournamentId: ID,
      name: 'Friday Knockout',
      venueName: 'The Crown',
      format: { kind: 'fixed', bestOf: 3 },
      players: ['Ann', 'Bob', 'Cat', 'Dan'],
    },
  });
  expect(response.statusCode).toBe(201);
  return bodyOf(response);
}

describe('running a tournament', () => {
  it("is made under the creator's profile name, takes a result, is listed at its venue, and is deleted", async () => {
    // As match-engine registers a player.
    await dynamo.client.send(
      new PutCommand({ TableName: usersTable, Item: { idpSubject: 'alice', email: 'alice@example.com', name: 'Alice', version: 1 } }),
    );

    expect(await create('alice')).toMatchObject({ creatorName: 'Alice', isCreator: true, version: 1 });
    const result = { result: { top: 2, bottom: 0 }, expectedVersion: 1 };
    expect((await call('PUT', `/tournaments/${ID}/matches/0`, { body: result })).statusCode).toBe(200);
    expect(bodyOf(await call('GET', `/tournaments/${ID}`, { subject: 'bob' }))).toMatchObject({ version: 2, isCreator: false });
    expect(bodyOf(await call('GET', '/venues/the-crown/tournaments')).tournaments).toHaveLength(1);

    expect((await call('DELETE', `/tournaments/${ID}`)).statusCode).toBe(204);
    expect(bodyOf(await call('GET', '/tournaments')).tournaments).toEqual([]);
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
