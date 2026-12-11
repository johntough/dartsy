import type { MatchHistoryItem, MatchHistoryRepository } from '../../src/match-history';

/** In-memory match history with the same rule as the DynamoDB repository: the first write of a match wins. */
export class FakeMatchHistoryRepository implements MatchHistoryRepository {
  readonly items: MatchHistoryItem[] = [];

  async save(item: MatchHistoryItem): Promise<boolean> {
    if (this.items.some((stored) => stored.idpSubject === item.idpSubject && stored.matchId === item.matchId)) {
      return false;
    }
    this.items.push(structuredClone(item));
    return true;
  }
}
