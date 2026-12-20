import type { Checkout, Finish121Item, Finish121Repository } from '../../src/finish-121';

/**
 * In-memory 121 Finish history with the same rules as the DynamoDB repository: the first write of a game wins, and a
 * personal best only ever improves.
 */
export class FakeFinish121Repository implements Finish121Repository {
  readonly items: Finish121Item[] = [];
  /** Each user's personal best: highest checkout, then fewest attempts. */
  readonly best = new Map<string, Checkout>();

  async save(item: Finish121Item): Promise<boolean> {
    if (this.items.some((stored) => stored.idpSubject === item.idpSubject && stored.gameId === item.gameId)) {
      return false;
    }
    this.items.push(structuredClone(item));
    return true;
  }

  async recordBest(idpSubject: string, highest: Checkout): Promise<boolean> {
    const best = this.best.get(idpSubject);
    if (
      best !== undefined &&
      (best.checkout > highest.checkout || (best.checkout === highest.checkout && best.attempts <= highest.attempts))
    ) {
      return false;
    }
    this.best.set(idpSubject, highest);
    return true;
  }
}
