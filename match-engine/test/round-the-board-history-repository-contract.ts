import { beforeEach, describe, expect, it } from 'vitest';
import type { RoundTheBoardHistoryRepository } from '../src/round-the-board-history';
import { roundTheBoardBest, roundTheBoardItem } from './fakes';

export interface RoundTheBoardHistoryContractSubject {
  repository: RoundTheBoardHistoryRepository;
  /** Stores an item as match-completion-service writes it. */
  seed(item: Record<string, any>): Promise<void>;
}

/**
 * The behaviour RoundTheBoardHistoryService relies on from a RoundTheBoardHistoryRepository. Run against the in-memory
 * fake (unit, fakes.test.ts) and DynamoDbRoundTheBoardHistoryRepository (integration), so they behave alike.
 */
export function roundTheBoardHistoryRepositoryContract(
  name: string,
  setUp: () => Promise<RoundTheBoardHistoryContractSubject>,
): void {
  describe(`RoundTheBoardHistoryRepository contract: ${name}`, () => {
    let repository: RoundTheBoardHistoryRepository;
    let seed: (item: Record<string, any>) => Promise<void>;

    beforeEach(async () => {
      ({ repository, seed } = await setUp());
    });

    const ids = (entries: { gameId: string }[]) => entries.map((entry) => entry.gameId);

    it('lists nothing for a user with no games', async () => {
      expect(await repository.list('alice', undefined, 10)).toEqual([]);
    });

    it("lists the user's games newest first, and only theirs", async () => {
      await seed(roundTheBoardItem('g-old', '2026-12-01T10:00:00.000Z'));
      await seed(roundTheBoardItem('g-new', '2026-12-03T10:00:00.000Z'));
      await seed(roundTheBoardItem('g-mid', '2026-12-02T10:00:00.000Z'));
      await seed(roundTheBoardItem('g-bob', '2026-12-04T10:00:00.000Z', 'bob'));

      expect(ids(await repository.list('alice', undefined, 10))).toEqual(['g-new', 'g-mid', 'g-old']);
      expect(ids(await repository.list('bob', undefined, 10))).toEqual(['g-bob']);
    });

    it('lists at most the limit, and carries on after a given game', async () => {
      for (const day of [1, 2, 3, 4, 5]) {
        await seed(roundTheBoardItem(`g${day}`, `2026-12-0${day}T10:00:00.000Z`));
      }

      expect(ids(await repository.list('alice', undefined, 2))).toEqual(['g5', 'g4']);
      expect(ids(await repository.list('alice', { completedAt: '2026-12-04T10:00:00.000Z', gameId: 'g4' }, 2))).toEqual([
        'g3',
        'g2',
      ]);
      expect(ids(await repository.list('alice', { completedAt: '2026-12-02T10:00:00.000Z', gameId: 'g2' }, 2))).toEqual([
        'g1',
      ]);
    });

    it("reads the user's personal best, and never lists it as a game", async () => {
      await seed(roundTheBoardItem('g1', '2026-12-01T10:00:00.000Z'));
      await seed(roundTheBoardBest(20));
      await seed(roundTheBoardBest(64, 'bob'));

      expect(await repository.best('alice')).toBe(20);
      expect(await repository.best('bob')).toBe(64);
      expect(ids(await repository.list('alice', undefined, 10))).toEqual(['g1']);
    });

    it('has no personal best for a user with no games', async () => {
      await seed(roundTheBoardBest(64, 'bob'));

      expect(await repository.best('alice')).toBeNull();
    });

    it('lists each game with its darts in all and at each double, but not its key or version', async () => {
      await seed(roundTheBoardItem('g1', '2026-12-01T10:00:00.000Z', 'alice', 7));

      expect(await repository.list('alice', undefined, 10)).toEqual([
        {
          gameId: 'g1',
          completedAt: '2026-12-01T10:00:00.000Z',
          totalDarts: 26,
          dartsPerDouble: [...Array(19).fill(1), 7],
        },
      ]);
    });
  });
}
