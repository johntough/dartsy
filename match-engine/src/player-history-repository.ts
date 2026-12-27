import { DeleteCommand, type DynamoDBDocumentClient, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { PlayerHistory } from './account-deletion';

/** How many games are deleted at a time. */
export const DELETE_BATCH = 50;

/**
 * Any of the history tables, for deleting a player's games: each is keyed by idpSubject and the game's ID, whose name
 * (`gameKey`) differs. The personal bests are items in the same tables, so they go too.
 */
export class DynamoDbPlayerHistory implements PlayerHistory {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly gameKey: 'matchId' | 'gameId',
  ) {}

  async deleteSome(idpSubject: string): Promise<boolean> {
    const { Items = [], LastEvaluatedKey } = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'idpSubject = :idpSubject',
        ExpressionAttributeValues: { ':idpSubject': idpSubject },
        ProjectionExpression: `idpSubject, ${this.gameKey}`,
        ConsistentRead: true,
        Limit: DELETE_BATCH,
      }),
    );
    // A request for each rather than BatchWriteItem, whose permission would also let this service write history.
    await Promise.all(Items.map((Key) => this.client.send(new DeleteCommand({ TableName: this.tableName, Key }))));
    return LastEvaluatedKey !== undefined;
  }
}
