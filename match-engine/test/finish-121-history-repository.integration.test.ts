import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { DynamoDbFinish121HistoryRepository } from '../src/finish-121-history-repository';
import { useDynamoDbLocal } from './dynamodb-local';
import { finish121HistoryRepositoryContract } from './finish-121-history-repository-contract';

const dynamo = useDynamoDbLocal();

// Its table has the same keys and index as Round the Board's. Against a table with the index as infra and dynamodb/init.sh create it: the start key an index needs is what the
// fake can't prove.
finish121HistoryRepositoryContract('DynamoDB', async () => {
  const tableName = await dynamo.createRoundTheBoardHistoryTable();
  return {
    repository: new DynamoDbFinish121HistoryRepository(dynamo.client, tableName),
    seed: async (item) => {
      await dynamo.client.send(new PutCommand({ TableName: tableName, Item: item }));
    },
  };
});
