import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll } from 'vitest';

/*
 * One DynamoDB Local container per test file; each test creates its own uniquely named table with the same key
 * schema as dynamodb/init.sh, so tests don't see each other's data.
 */

export interface DynamoDbLocal {
  client: DynamoDBDocumentClient;
  createTable(prefix: string, key: string): Promise<string>;
  /** A match history table, with its index, as dynamodb/init.sh creates it. */
  createMatchHistoryTable(): Promise<string>;
  /** A Round the Board history table, with its index, as dynamodb/init.sh creates it. */
  createRoundTheBoardHistoryTable(): Promise<string>;
  /** Tournaments and venues tables, with the tournaments' two indexes, as dynamodb/init.sh creates them. */
  createTournamentTables(): Promise<{ tournaments: string; venues: string }>;
}

/** What the tournament indexes project besides their keys (infra/lib/data-stack.ts): the fields a list shows. */
const TOURNAMENT_SUMMARY_ATTRIBUTES = ['name', 'nameKey', 'venueName', 'playerCount', 'status', 'champion', 'creatorName'];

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

  local.createMatchHistoryTable = async () => {
    const tableName = `match-history-${crypto.randomUUID()}`;
    await local.client.send(
      new CreateTableCommand({
        TableName: tableName,
        AttributeDefinitions: [
          { AttributeName: 'idpSubject', AttributeType: 'S' },
          { AttributeName: 'matchId', AttributeType: 'S' },
          { AttributeName: 'completedAt', AttributeType: 'S' },
        ],
        KeySchema: [
          { AttributeName: 'idpSubject', KeyType: 'HASH' },
          { AttributeName: 'matchId', KeyType: 'RANGE' },
        ],
        LocalSecondaryIndexes: [
          {
            IndexName: 'byCompletedAt',
            KeySchema: [
              { AttributeName: 'idpSubject', KeyType: 'HASH' },
              { AttributeName: 'completedAt', KeyType: 'RANGE' },
            ],
            Projection: { ProjectionType: 'INCLUDE', NonKeyAttributes: ['summary'] },
          },
        ],
        BillingMode: 'PAY_PER_REQUEST',
      }),
    );
    return tableName;
  };

  local.createRoundTheBoardHistoryTable = async () => {
    const tableName = `round-the-board-history-${crypto.randomUUID()}`;
    await local.client.send(
      new CreateTableCommand({
        TableName: tableName,
        AttributeDefinitions: [
          { AttributeName: 'idpSubject', AttributeType: 'S' },
          { AttributeName: 'gameId', AttributeType: 'S' },
          { AttributeName: 'completedAt', AttributeType: 'S' },
        ],
        KeySchema: [
          { AttributeName: 'idpSubject', KeyType: 'HASH' },
          { AttributeName: 'gameId', KeyType: 'RANGE' },
        ],
        LocalSecondaryIndexes: [
          {
            IndexName: 'byCompletedAt',
            KeySchema: [
              { AttributeName: 'idpSubject', KeyType: 'HASH' },
              { AttributeName: 'completedAt', KeyType: 'RANGE' },
            ],
            Projection: { ProjectionType: 'ALL' },
          },
        ],
        BillingMode: 'PAY_PER_REQUEST',
      }),
    );
    return tableName;
  };

  local.createTournamentTables = async () => {
    const id = crypto.randomUUID();
    const tournaments = `tournaments-${id}`;
    const venues = `venues-${id}`;
    const index = (indexName: string, partitionKey: string, extra: string[]) => ({
      IndexName: indexName,
      KeySchema: [
        { AttributeName: partitionKey, KeyType: 'HASH' as const },
        { AttributeName: 'createdAt', KeyType: 'RANGE' as const },
      ],
      Projection: { ProjectionType: 'INCLUDE' as const, NonKeyAttributes: [...TOURNAMENT_SUMMARY_ATTRIBUTES, ...extra] },
    });
    await local.client.send(
      new CreateTableCommand({
        TableName: tournaments,
        AttributeDefinitions: [
          { AttributeName: 'tournamentId', AttributeType: 'S' },
          { AttributeName: 'feed', AttributeType: 'S' },
          { AttributeName: 'venueKey', AttributeType: 'S' },
          { AttributeName: 'createdAt', AttributeType: 'S' },
        ],
        KeySchema: [{ AttributeName: 'tournamentId', KeyType: 'HASH' }],
        GlobalSecondaryIndexes: [index('byCreatedAt', 'feed', ['venueKey']), index('byVenue', 'venueKey', [])],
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
    return { tournaments, venues };
  };

  return local;
}
