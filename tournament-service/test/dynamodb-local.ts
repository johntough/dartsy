import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { CODES_PARTITION, type StoredCode, codeKey } from '@dartsy/shared/creation-codes';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, expect } from 'vitest';
import type { StoredTournament } from '../src/tournament-bracket';
import { DynamoDbTournamentRepository, type TournamentTables } from '../src/tournament-repository';
import { storedCode } from './fakes';

/*
 * One DynamoDB Local container per test file; each test creates its own uniquely named table with the same key
 * schema as dynamodb/init.sh, so tests don't see each other's data.
 */

export interface DynamoDbLocal {
  client: DynamoDBDocumentClient;
  createTable(prefix: string, key: string): Promise<string>;
  /** Tournaments (with its two indexes), venues and tournament scoring tables, as dynamodb/init.sh creates them. */
  createTournamentTables(): Promise<TournamentTables>;
}

/** What both tournament indexes project besides their keys (infra/lib/data-stack.ts): the fields a list shows. */
const TOURNAMENT_SUMMARY_ATTRIBUTES = ['name', 'venueName', 'startsAt', 'playerCount', 'champion', 'creatorName'];

/** Puts a code there, as infra/scripts/creation-codes.ts would. */
export function putCode(client: DynamoDBDocumentClient, scoring: string, codeHash: string, code: StoredCode = storedCode()) {
  return client.send(new PutCommand({ TableName: scoring, Item: { tournamentId: CODES_PARTITION, itemKey: codeKey(codeHash), ...code } }));
}

/** Creates a tournament, with a code of its own. */
export async function createTournament(client: DynamoDBDocumentClient, tables: TournamentTables, tournament: StoredTournament): Promise<void> {
  const codeHash = crypto.randomUUID();
  await putCode(client, tables.scoring, codeHash);
  expect(await new DynamoDbTournamentRepository(client, tables).create(tournament, codeHash)).toBe('created');
}

export function useDynamoDbLocal(): DynamoDbLocal {
  let container: StartedTestContainer;
  const local = {} as DynamoDbLocal;

  beforeAll(async () => {
    container = await new GenericContainer('amazon/dynamodb-local:2.6.1')
      .withCommand(['-jar', 'DynamoDBLocal.jar', '-inMemory', '-sharedDb'])
      .withExposedPorts(8000)
      .start();
    local.client = DynamoDBDocumentClient.from(
      new DynamoDBClient({
        endpoint: `http://${container.getHost()}:${container.getMappedPort(8000)}`,
        region: 'eu-west-2',
        credentials: { accessKeyId: 'x', secretAccessKey: 'x' },
      }),
    );
  });

  afterAll(async () => {
    local.client?.destroy();
    await container?.stop();
  });

  local.createTable = async (prefix: string, key: string) => {
    const tableName = `${prefix}-${crypto.randomUUID()}`;
    await local.client.send(
      new CreateTableCommand({
        TableName: tableName,
        AttributeDefinitions: [{ AttributeName: key, AttributeType: 'S' }],
        KeySchema: [{ AttributeName: key, KeyType: 'HASH' }],
        BillingMode: 'PAY_PER_REQUEST',
      }),
    );
    return tableName;
  };

  local.createTournamentTables = async () => {
    const id = crypto.randomUUID();
    const tournaments = `tournaments-${id}`;
    const venues = `venues-${id}`;
    const scoring = `tournament-scoring-${id}`;
    const index = (indexName: string, partitionKey: string, extra: string[]) => ({
      IndexName: indexName,
      KeySchema: [
        { AttributeName: partitionKey, KeyType: 'HASH' as const },
        { AttributeName: 'startOrder', KeyType: 'RANGE' as const },
      ],
      Projection: { ProjectionType: 'INCLUDE' as const, NonKeyAttributes: [...TOURNAMENT_SUMMARY_ATTRIBUTES, ...extra] },
    });
    await local.client.send(
      new CreateTableCommand({
        TableName: tournaments,
        AttributeDefinitions: [
          { AttributeName: 'tournamentId', AttributeType: 'S' },
          { AttributeName: 'status', AttributeType: 'S' },
          { AttributeName: 'venueKey', AttributeType: 'S' },
          { AttributeName: 'startOrder', AttributeType: 'S' },
          { AttributeName: 'creatorSubject', AttributeType: 'S' },
        ],
        KeySchema: [{ AttributeName: 'tournamentId', KeyType: 'HASH' }],
        GlobalSecondaryIndexes: [
          index('byStatus', 'status', ['venueKey']),
          index('byVenueStartsAt', 'venueKey', ['status']),
          {
            IndexName: 'byCreator',
            KeySchema: [
              { AttributeName: 'creatorSubject', KeyType: 'HASH' },
              { AttributeName: 'tournamentId', KeyType: 'RANGE' },
            ],
            Projection: { ProjectionType: 'KEYS_ONLY' },
          },
        ],
        BillingMode: 'PAY_PER_REQUEST',
      }),
    );
    await local.client.send(
      new CreateTableCommand({
        TableName: venues,
        AttributeDefinitions: [
          { AttributeName: 'scope', AttributeType: 'S' },
          { AttributeName: 'venueKey', AttributeType: 'S' },
        ],
        KeySchema: [
          { AttributeName: 'scope', KeyType: 'HASH' },
          { AttributeName: 'venueKey', KeyType: 'RANGE' },
        ],
        BillingMode: 'PAY_PER_REQUEST',
      }),
    );
    await local.client.send(
      new CreateTableCommand({
        TableName: scoring,
        AttributeDefinitions: [
          { AttributeName: 'tournamentId', AttributeType: 'S' },
          { AttributeName: 'itemKey', AttributeType: 'S' },
        ],
        KeySchema: [
          { AttributeName: 'tournamentId', KeyType: 'HASH' },
          { AttributeName: 'itemKey', KeyType: 'RANGE' },
        ],
        BillingMode: 'PAY_PER_REQUEST',
      }),
    );
    return { tournaments, venues, scoring };
  };

  return local;
}
