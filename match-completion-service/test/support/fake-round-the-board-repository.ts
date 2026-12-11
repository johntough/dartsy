import type { RoundTheBoardItem, RoundTheBoardRepository } from '../../src/round-the-board';

/**
 * In-memory Round the Board history with the same rules as the DynamoDB repository: the first write of a game wins,
 * and a personal best only ever goes down.
 */
export class FakeRoundTheBoardRepository implements RoundTheBoardRepository {
  readonly items: RoundTheBoardItem[] = [];
  /** Each user's personal best: fewest darts. */
  readonly best = new Map<string, number>();

  async save(item: RoundTheBoardItem): Promise<boolean> {
    if (this.items.some((stored) => stored.idpSubject === item.idpSubject && stored.gameId === item.gameId)) {
      return false;
    }
    this.items.push(structuredClone(item));
    return true;
  }

  async recordBest(idpSubject: string, totalDarts: number): Promise<boolean> {
    const best = this.best.get(idpSubject);
    if (best !== undefined && best <= totalDarts) return false;
    this.best.set(idpSubject, totalDarts);
    return true;
  }
}
