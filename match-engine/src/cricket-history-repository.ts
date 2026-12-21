import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { type CricketHistoryEntry, type CricketHistoryRepository, toBestMpr, toCricketEntry } from './cricket-history';
import type { RoundTheBoardHistoryKey } from './round-the-board-history';
import { getBestItem, queryGames } from './round-the-board-history-repository';

/** The Cricket history table, keyed and indexed as Round the Board's. Written only by match-completion-service. */
export class DynamoDbCricketHistoryRepository implements CricketHistoryRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async list(idpSubject: string, after: RoundTheBoardHistoryKey | undefined, limit: number): Promise<CricketHistoryEntry[]> {
    return (await queryGames(this.client, this.tableName, idpSubject, after, limit)).map(toCricketEntry);
  }

  async best(idpSubject: string): Promise<number | null> {
    return toBestMpr(await getBestItem(this.client, this.tableName, idpSubject, 'bestMprHundredths'));
  }
}
