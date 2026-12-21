import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { DynamoDbCricketHistoryRepository } from '../src/cricket-history-repository';
import { cricketHistoryRepositoryContract } from './cricket-history-repository-contract';
import { useDynamoDbLocal } from './dynamodb-local';

const dynamo = useDynamoDbLocal();

// Its table has the same keys and index as Round the Board's: the start key an index needs is what the fake can't prove.
cricketHistoryRepositoryContract('DynamoDB', async () => {
  const tableName = await dynamo.createRoundTheBoardHistoryTable();
  return {
    repository: new DynamoDbCricketHistoryRepository(dynamo.client, tableName),
    seed: async (item) => {
      await dynamo.client.send(new PutCommand({ TableName: tableName, Item: item }));
    },
  };
});
