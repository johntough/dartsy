import { type DynamoDBDocumentClient, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { type CricketItem, type CricketRepository, putCricketInput, updateBestMprInput } from './cricket';
import { unlessConditionFails } from './round-the-board-repository';

/** The Cricket history table, keyed by idpSubject and gameId. Sends the writes cricket.ts builds. */
export class DynamoDbCricketRepository implements CricketRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async save(item: CricketItem): Promise<boolean> {
    return unlessConditionFails(this.client.send(new PutCommand(putCricketInput(this.tableName, item))));
  }

  async recordBest(idpSubject: string, mprHundredths: number): Promise<boolean> {
    return unlessConditionFails(
      this.client.send(new UpdateCommand(updateBestMprInput(this.tableName, idpSubject, mprHundredths))),
    );
  }
}
