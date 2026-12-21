import { beforeEach, describe, expect, it } from 'vitest';
import type { CricketHistoryRepository } from '../src/cricket-history';
import { cricketBest, cricketItem } from './fakes';

export interface CricketHistoryContractSubject {
  repository: CricketHistoryRepository;
  /** Stores an item as match-completion-service writes it. */
  seed(item: Record<string, any>): Promise<void>;
}

/**
 * The behaviour CricketHistoryService relies on from a CricketHistoryRepository. Run against the in-memory fake (unit,
 * fakes.test.ts) and DynamoDbCricketHistoryRepository (integration), so they behave alike.
 */
export function cricketHistoryRepositoryContract(name: string, setUp: () => Promise<CricketHistoryContractSubject>): void {
  describe(`CricketHistoryRepository contract: ${name}`, () => {
    let repository: CricketHistoryRepository;
    let seed: (item: Record<string, any>) => Promise<void>;

    beforeEach(async () => {
      ({ repository, seed } = await setUp());
    });

    const ids = (entries: { gameId: string }[]) => entries.map((entry) => entry.gameId);

    it('has no games and no personal best for a new user', async () => {
      await seed(cricketItem('g-bob', '2026-12-04T10:00:00.000Z', 'bob'));
      await seed(cricketBest(262, 'bob'));

      expect(await repository.list('alice', undefined, 10)).toEqual([]);
      expect(await repository.best('alice')).toBeNull();
    });

    it("lists the user's games newest first, up to the limit, carrying on after a given game", async () => {
      for (const day of [2, 1, 3]) await seed(cricketItem(`g${day}`, `2026-12-0${day}T10:00:00.000Z`));

      expect(ids(await repository.list('alice', undefined, 2))).toEqual(['g3', 'g2']);
      expect(ids(await repository.list('alice', { completedAt: '2026-12-02T10:00:00.000Z', gameId: 'g2' }, 2))).toEqual([
        'g1',
      ]);
    });

    it("reads the user's personal best, and never lists it as a game", async () => {
      const { idpSubject: _, version: __, ...entry } = cricketItem('g1', '2026-12-01T10:00:00.000Z');
      await seed(cricketItem('g1', '2026-12-01T10:00:00.000Z'));
      await seed(cricketBest(788));

      expect(await repository.best('alice')).toBe(788);
      expect(await repository.list('alice', undefined, 10)).toEqual([entry]);
    });
  });
}
