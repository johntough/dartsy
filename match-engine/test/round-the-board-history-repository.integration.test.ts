import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { DynamoDbRoundTheBoardHistoryRepository } from '../src/round-the-board-history-repository';
import { useDynamoDbLocal } from './dynamodb-local';
import { roundTheBoardHistoryRepositoryContract } from './round-the-board-history-repository-contract';

const dynamo = useDynamoDbLocal();

// Against a table with the index as infra and dynamodb/init.sh create it: the start key an index needs is what the
// fake can't prove.
roundTheBoardHistoryRepositoryContract('DynamoDB', async () => {
  const tableName = await dynamo.createRoundTheBoardHistoryTable();
  return {
    repository: new DynamoDbRoundTheBoardHistoryRepository(dynamo.client, tableName),
    seed: async (item) => {
      await dynamo.client.send(new PutCommand({ TableName: tableName, Item: item }));
    },
  };
});
