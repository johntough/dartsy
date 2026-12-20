import { type DynamoDBDocumentClient, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import {
  type Checkout,
  type Finish121Item,
  type Finish121Repository,
  putFinish121Input,
  updateBestCheckoutInput,
} from './finish-121';
import { unlessConditionFails } from './round-the-board-repository';

/** The 121 Finish history table, keyed by idpSubject and gameId. Sends the writes finish-121.ts builds. */
export class DynamoDbFinish121Repository implements Finish121Repository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async save(item: Finish121Item): Promise<boolean> {
    return unlessConditionFails(this.client.send(new PutCommand(putFinish121Input(this.tableName, item))));
  }

  async recordBest(idpSubject: string, highest: Checkout): Promise<boolean> {
    return unlessConditionFails(
      this.client.send(new UpdateCommand(updateBestCheckoutInput(this.tableName, idpSubject, highest))),
    );
  }
}
