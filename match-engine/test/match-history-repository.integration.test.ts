import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { useDynamoDbLocal } from './dynamodb-local';
import { DynamoDbMatchHistoryRepository } from '../src/match-history-repository';
import { matchHistoryRepositoryContract } from './match-history-repository-contract';

const dynamo = useDynamoDbLocal();

// Against a table with the index as infra and dynamodb/init.sh create it: the projection (summary only) and the
// start key an index needs are what the fake can't prove.
matchHistoryRepositoryContract('DynamoDB', async () => {
  const tableName = await dynamo.createMatchHistoryTable();
  return {
    repository: new DynamoDbMatchHistoryRepository(dynamo.client, tableName),
    seed: async (item) => {
      await dynamo.client.send(new PutCommand({ TableName: tableName, Item: item }));
    },
  };
});
