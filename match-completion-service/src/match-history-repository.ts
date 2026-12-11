import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { type DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { type MatchHistoryItem, type MatchHistoryRepository, putHistoryInput } from './match-history';

/** The match history table, keyed by idpSubject and matchId. Sends the put match-history.ts builds. */
export class DynamoDbMatchHistoryRepository implements MatchHistoryRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async save(item: MatchHistoryItem): Promise<boolean> {
    try {
      await this.client.send(new PutCommand(putHistoryInput(this.tableName, item)));
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        return false;
      }
      throw error;
    }
  }
}
