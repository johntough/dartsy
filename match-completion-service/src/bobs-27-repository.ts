import { type DynamoDBDocumentClient, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { type Bobs27Item, type Bobs27Repository, putBobs27Input, updateBestScoreInput } from './bobs-27';
import { unlessConditionFails } from './round-the-board-repository';

/** The Bob's 27 history table, keyed by idpSubject and gameId. Sends the writes bobs-27.ts builds. */
export class DynamoDbBobs27Repository implements Bobs27Repository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async save(item: Bobs27Item): Promise<boolean> {
    return unlessConditionFails(this.client.send(new PutCommand(putBobs27Input(this.tableName, item))));
  }

  async recordBest(idpSubject: string, score: number): Promise<boolean> {
    return unlessConditionFails(
      this.client.send(new UpdateCommand(updateBestScoreInput(this.tableName, idpSubject, score))),
    );
  }
}
