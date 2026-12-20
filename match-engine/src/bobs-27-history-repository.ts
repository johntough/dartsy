import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { type Bobs27HistoryEntry, type Bobs27HistoryRepository, toBestScore, toBobs27Entry } from './bobs-27-history';
import type { RoundTheBoardHistoryKey } from './round-the-board-history';
import { getBestItem, queryGames } from './round-the-board-history-repository';

/** The Bob's 27 history table, keyed and indexed as Round the Board's. Written only by match-completion-service. */
export class DynamoDbBobs27HistoryRepository implements Bobs27HistoryRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async list(
    idpSubject: string,
    after: RoundTheBoardHistoryKey | undefined,
    limit: number,
  ): Promise<Bobs27HistoryEntry[]> {
    return (await queryGames(this.client, this.tableName, idpSubject, after, limit)).map(toBobs27Entry);
  }

  async best(idpSubject: string): Promise<number | null> {
    return toBestScore(await getBestItem(this.client, this.tableName, idpSubject, 'bestScore'));
  }
}
