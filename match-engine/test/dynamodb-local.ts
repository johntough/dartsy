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
  /** A practice history table, Round the Board's or Bob's 27's, with its index, as dynamodb/init.sh creates them. */
  createRoundTheBoardHistoryTable(): Promise<string>;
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

  return local;
}
