import { type DynamoDBDocumentClient, GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import {
  BEST_GAME_ID,
  type RoundTheBoardHistoryEntry,
  type RoundTheBoardHistoryKey,
  type RoundTheBoardHistoryRepository,
  toBest,
  toRoundTheBoardEntry,
} from './round-the-board-history';

/**
 * The local secondary index listing a user's games by completedAt, projecting every attribute. Created with the table
 * (infra/lib/data-stack.ts, dynamodb/init.sh), which can't change it later.
 */
export const BY_COMPLETED_AT_INDEX = 'byCompletedAt';

/** The Round the Board history table, keyed by idpSubject and gameId. Written only by match-completion-service. */
export class DynamoDbRoundTheBoardHistoryRepository implements RoundTheBoardHistoryRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async list(
    idpSubject: string,
    after: RoundTheBoardHistoryKey | undefined,
    limit: number,
  ): Promise<RoundTheBoardHistoryEntry[]> {
    return (await queryGames(this.client, this.tableName, idpSubject, after, limit)).map(toRoundTheBoardEntry);
  }

  async best(idpSubject: string): Promise<number | null> {
    return toBest(await getBestItem(this.client, this.tableName, idpSubject, 'bestTotalDarts'));
  }
}

/** A user's items in a practice game's history table, newest first by its byCompletedAt index: at most `limit`. */
export async function queryGames(
  client: DynamoDBDocumentClient,
  tableName: string,
  idpSubject: string,
  after: RoundTheBoardHistoryKey | undefined,
  limit: number,
): Promise<Record<string, unknown>[]> {
  const { Items = [] } = await client.send(
    new QueryCommand({
      TableName: tableName,
      IndexName: BY_COMPLETED_AT_INDEX,
      KeyConditionExpression: '#idpSubject = :idpSubject',
      ExpressionAttributeNames: { '#idpSubject': 'idpSubject' },
      ExpressionAttributeValues: { ':idpSubject': idpSubject },
      ScanIndexForward: false,
      Limit: limit,
      // An index's start key names the table's key and the index's. The partition is always the caller's.
      ...(after !== undefined && {
        ExclusiveStartKey: { idpSubject, gameId: after.gameId, completedAt: after.completedAt },
      }),
    }),
  );
  return Items;
}

/** A user's personal best item in a practice game's history table, with only `attributes` (names, with commas); undefined with none. */
export async function getBestItem(
  client: DynamoDBDocumentClient,
  tableName: string,
  idpSubject: string,
  attributes: string,
): Promise<Record<string, unknown> | undefined> {
  const { Item } = await client.send(
    new GetCommand({
      TableName: tableName,
      Key: { idpSubject, gameId: BEST_GAME_ID },
      ProjectionExpression: attributes,
    }),
  );
  return Item;
}
