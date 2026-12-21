import type { CricketItem, CricketRepository } from '../../src/cricket';

/**
 * In-memory Cricket history with the same rules as the DynamoDB repository: the first write of a game wins, and a
 * personal best only ever goes up.
 */
export class FakeCricketRepository implements CricketRepository {
  readonly items: CricketItem[] = [];
  /** Each user's best MPR, in hundredths. */
  readonly best = new Map<string, number>();

  async save(item: CricketItem): Promise<boolean> {
    if (this.items.some((stored) => stored.idpSubject === item.idpSubject && stored.gameId === item.gameId)) {
      return false;
    }
    this.items.push(structuredClone(item));
    return true;
  }

  async recordBest(idpSubject: string, mprHundredths: number): Promise<boolean> {
    const best = this.best.get(idpSubject);
    if (best !== undefined && best >= mprHundredths) return false;
    this.best.set(idpSubject, mprHundredths);
    return true;
  }
}
