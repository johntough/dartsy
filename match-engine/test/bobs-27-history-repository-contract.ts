import { beforeEach, describe, expect, it } from 'vitest';
import type { Bobs27HistoryRepository } from '../src/bobs-27-history';
import { bobs27Best, bobs27Item } from './fakes';

export interface Bobs27HistoryContractSubject {
  repository: Bobs27HistoryRepository;
  /** Stores an item as match-completion-service writes it. */
  seed(item: Record<string, any>): Promise<void>;
}

/**
 * The behaviour Bobs27HistoryService relies on from a Bobs27HistoryRepository. Run against the in-memory fake (unit,
 * fakes.test.ts) and DynamoDbBobs27HistoryRepository (integration), so they behave alike.
 */
export function bobs27HistoryRepositoryContract(name: string, setUp: () => Promise<Bobs27HistoryContractSubject>): void {
  describe(`Bobs27HistoryRepository contract: ${name}`, () => {
    let repository: Bobs27HistoryRepository;
    let seed: (item: Record<string, any>) => Promise<void>;

    beforeEach(async () => {
      ({ repository, seed } = await setUp());
    });

    const ids = (entries: { gameId: string }[]) => entries.map((entry) => entry.gameId);

    it('has no games and no personal best for a new user', async () => {
      await seed(bobs27Item('g-bob', '2026-12-04T10:00:00.000Z', 'bob'));
      await seed(bobs27Best(187, 'bob'));

      expect(await repository.list('alice', undefined, 10)).toEqual([]);
      expect(await repository.best('alice')).toBeNull();
    });

    it("lists the user's games newest first, up to the limit, carrying on after a given game", async () => {
      for (const day of [2, 1, 3]) await seed(bobs27Item(`g${day}`, `2026-12-0${day}T10:00:00.000Z`));

      expect(ids(await repository.list('alice', undefined, 2))).toEqual(['g3', 'g2']);
      expect(ids(await repository.list('alice', { completedAt: '2026-12-02T10:00:00.000Z', gameId: 'g2' }, 2))).toEqual([
        'g1',
      ]);
    });

    it("reads the user's personal best, and never lists it as a game", async () => {
      await seed(bobs27Item('g1', '2026-12-01T10:00:00.000Z'));
      await seed(bobs27Best(187));

      expect(await repository.best('alice')).toBe(187);
      expect(await repository.list('alice', undefined, 10)).toEqual([
        { gameId: 'g1', completedAt: '2026-12-01T10:00:00.000Z', score: -3, hitsPerDouble: [0, 0, 0, 0, 0] },
      ]);
    });
  });
}
