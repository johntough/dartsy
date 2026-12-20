import type { Bobs27Item, Bobs27Repository } from '../../src/bobs-27';

/**
 * In-memory Bob's 27 history with the same rules as the DynamoDB repository: the first write of a game wins, and a
 * personal best only ever goes up.
 */
export class FakeBobs27Repository implements Bobs27Repository {
  readonly items: Bobs27Item[] = [];
  /** Each user's personal best: highest score. */
  readonly best = new Map<string, number>();

  async save(item: Bobs27Item): Promise<boolean> {
    if (this.items.some((stored) => stored.idpSubject === item.idpSubject && stored.gameId === item.gameId)) {
      return false;
    }
    this.items.push(structuredClone(item));
    return true;
  }

  async recordBest(idpSubject: string, score: number): Promise<boolean> {
    const best = this.best.get(idpSubject);
    if (best !== undefined && best >= score) return false;
    this.best.set(idpSubject, score);
    return true;
  }
}
