import { beforeEach, describe, expect, it } from 'vitest';
import type { Finish121HistoryRepository } from '../src/finish-121-history';
import { finish121Best, finish121Item } from './fakes';

export interface Finish121HistoryContractSubject {
  repository: Finish121HistoryRepository;
  /** Stores an item as match-completion-service writes it. */
  seed(item: Record<string, any>): Promise<void>;
}

/**
 * The behaviour Finish121HistoryService relies on from a Finish121HistoryRepository. Run against the in-memory fake (unit,
 * fakes.test.ts) and DynamoDbFinish121HistoryRepository (integration), so they behave alike.
 */
export function finish121HistoryRepositoryContract(name: string, setUp: () => Promise<Finish121HistoryContractSubject>): void {
  describe(`Finish121HistoryRepository contract: ${name}`, () => {
    let repository: Finish121HistoryRepository;
    let seed: (item: Record<string, any>) => Promise<void>;

    beforeEach(async () => {
      ({ repository, seed } = await setUp());
    });

    const ids = (entries: { gameId: string }[]) => entries.map((entry) => entry.gameId);

    it('has no games and no personal best for a new user', async () => {
      await seed(finish121Item('g-bob', '2026-12-04T10:00:00.000Z', 'bob'));
      await seed(finish121Best({ checkout: 130, attempts: 24 }, 'bob'));

      expect(await repository.list('alice', undefined, 10)).toEqual([]);
      expect(await repository.best('alice')).toBeNull();
    });

    it("lists the user's games newest first, up to the limit, carrying on after a given game", async () => {
      for (const day of [2, 1, 3]) await seed(finish121Item(`g${day}`, `2026-12-0${day}T10:00:00.000Z`));

      expect(ids(await repository.list('alice', undefined, 2))).toEqual(['g3', 'g2']);
      expect(ids(await repository.list('alice', { completedAt: '2026-12-02T10:00:00.000Z', gameId: 'g2' }, 2))).toEqual([
        'g1',
      ]);
    });

    it("reads the user's personal best, and never lists it as a game", async () => {
      await seed(finish121Item('g1', '2026-12-01T10:00:00.000Z'));
      await seed(finish121Best({ checkout: 130, attempts: 24 }));

      expect(await repository.best('alice')).toEqual({ checkout: 130, attempts: 24 });
      expect(await repository.list('alice', undefined, 10)).toEqual([
        { gameId: 'g1', completedAt: '2026-12-01T10:00:00.000Z', highestCheckout: 121, attemptsToHighest: 2, attempts: [0, 6, 0] },
      ]);
    });
  });
}
