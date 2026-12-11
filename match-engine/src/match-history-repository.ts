import { type DynamoDBDocumentClient, GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import {
  type HistoryKey,
  type MatchHistoryDetail,
  type MatchHistoryEntry,
  type MatchHistoryRepository,
  toDetail,
  toEntry,
} from './match-history';

/**
 * The local secondary index listing a user's matches by completedAt. Created with the table (infra/lib/data-stack.ts,
 * dynamodb/init.sh), which can't change it later.
 */
export const BY_COMPLETED_AT_INDEX = 'byCompletedAt';

/** The match history table, keyed by idpSubject and matchId. Written only by match-completion-service. */
export class DynamoDbMatchHistoryRepository implements MatchHistoryRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async list(idpSubject: string, after: HistoryKey | undefined, limit: number): Promise<MatchHistoryEntry[]> {
    const { Items = [] } = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: BY_COMPLETED_AT_INDEX,
        KeyConditionExpression: '#idpSubject = :idpSubject',
        ExpressionAttributeNames: { '#idpSubject': 'idpSubject' },
        ExpressionAttributeValues: { ':idpSubject': idpSubject },
        ScanIndexForward: false,
        Limit: limit,
        // An index's start key names the table's key and the index's. The partition is always the caller's.
        ...(after !== undefined && {
          ExclusiveStartKey: { idpSubject, matchId: after.matchId, completedAt: after.completedAt },
        }),
      }),
    );
    return Items.map(toEntry);
  }

  async find(idpSubject: string, matchId: string): Promise<MatchHistoryDetail | undefined> {
    const { Item } = await this.client.send(new GetCommand({ TableName: this.tableName, Key: { idpSubject, matchId } }));
    return Item === undefined ? undefined : toDetail(Item);
  }
}
