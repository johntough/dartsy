import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import {
  type BestCheckout,
  type Finish121HistoryEntry,
  type Finish121HistoryRepository,
  toBestCheckout,
  toFinish121Entry,
} from './finish-121-history';
import type { RoundTheBoardHistoryKey } from './round-the-board-history';
import { getBestItem, queryGames } from './round-the-board-history-repository';

/** The 121 Finish history table, keyed and indexed as Round the Board's. Written only by match-completion-service. */
export class DynamoDbFinish121HistoryRepository implements Finish121HistoryRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async list(
    idpSubject: string,
    after: RoundTheBoardHistoryKey | undefined,
    limit: number,
  ): Promise<Finish121HistoryEntry[]> {
    return (await queryGames(this.client, this.tableName, idpSubject, after, limit)).map(toFinish121Entry);
  }

  async best(idpSubject: string): Promise<BestCheckout | null> {
    return toBestCheckout(await getBestItem(this.client, this.tableName, idpSubject, 'bestCheckout, bestAttempts'));
  }
}
