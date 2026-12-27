import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { CODES_PARTITION, type StoredCode, codeKey } from '@dartsy/shared/creation-codes';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll } from 'vitest';

/*
 * One DynamoDB Local container per test file; each test creates its own uniquely named table with the same key
 * schema as dynamodb/init.sh, so tests don't see each other's data.
 */

export interface DynamoDbLocal {
  client: DynamoDBDocumentClient;
  createTable(prefix: string, key: string): Promise<string>;
  /** The leagues table with its two indexes, as dynamodb/init.sh creates it. */
  createLeaguesTable(): Promise<string>;
}

/** Puts a code there, as infra/scripts/creation-codes.ts would. */
export function putCode(client: DynamoDBDocumentClient, tableName: string, codeHash: string, code: StoredCode) {
  return client.send(new PutCommand({ TableName: tableName, Item: { leagueId: CODES_PARTITION, itemKey: codeKey(codeHash), ...code } }));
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

  local.createLeaguesTable = async () => {
    const tableName = `leagues-${crypto.randomUUID()}`;
    const key = (partitionKey: string, sortKey: string) => [
      { AttributeName: partitionKey, KeyType: 'HASH' as const },
      { AttributeName: sortKey, KeyType: 'RANGE' as const },
    ];
    await local.client.send(
      new CreateTableCommand({
        TableName: tableName,
        AttributeDefinitions: ['leagueId', 'itemKey', 'listing', 'nameOrder', 'adminSubject'].map((name) => ({
          AttributeName: name,
          AttributeType: 'S',
        })),
        KeySchema: key('leagueId', 'itemKey'),
        GlobalSecondaryIndexes: [
          {
            IndexName: 'byListing',
            KeySchema: key('listing', 'nameOrder'),
            Projection: { ProjectionType: 'INCLUDE', NonKeyAttributes: ['summary'] },
          },
          {
            IndexName: 'byAdministrator',
            KeySchema: key('adminSubject', 'leagueId'),
            Projection: { ProjectionType: 'KEYS_ONLY' },
          },
        ],
        BillingMode: 'PAY_PER_REQUEST',
      }),
    );
    return tableName;
  };

  return local;
}
