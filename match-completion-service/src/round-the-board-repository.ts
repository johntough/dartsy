import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { type DynamoDBDocumentClient, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import {
  type RoundTheBoardItem,
  type RoundTheBoardRepository,
  putRoundTheBoardInput,
  updateBestInput,
} from './round-the-board';

/** The Round the Board history table, keyed by idpSubject and gameId. Sends the writes round-the-board.ts builds. */
export class DynamoDbRoundTheBoardRepository implements RoundTheBoardRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async save(item: RoundTheBoardItem): Promise<boolean> {
    return unlessConditionFails(this.client.send(new PutCommand(putRoundTheBoardInput(this.tableName, item))));
  }

  async recordBest(idpSubject: string, totalDarts: number): Promise<boolean> {
    return unlessConditionFails(
      this.client.send(new UpdateCommand(updateBestInput(this.tableName, idpSubject, totalDarts))),
    );
  }
}

/** A conditional write: true if it was made, false if its condition failed. Throws on any other error. */
export async function unlessConditionFails(write: Promise<unknown>): Promise<boolean> {
  try {
    await write;
    return true;
  } catch (error) {
    if (error instanceof ConditionalCheckFailedException) {
      return false;
    }
    throw error;
  }
}
