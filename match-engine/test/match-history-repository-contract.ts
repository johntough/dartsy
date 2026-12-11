import { beforeEach, describe, expect, it } from 'vitest';
import type { MatchHistoryRepository } from '../src/match-history';
import { historyItem } from './fakes';

export interface MatchHistoryContractSubject {
  repository: MatchHistoryRepository;
  /** Stores an item as match-completion-service writes it. */
  seed(item: Record<string, any>): Promise<void>;
}

/**
 * The behaviour MatchHistoryService relies on from a MatchHistoryRepository. Run against the in-memory fake (unit,
 * fakes.test.ts) and DynamoDbMatchHistoryRepository (integration), so the fake the service and handler tests use
 * behaves like the real one.
 */
export function matchHistoryRepositoryContract(name: string, setUp: () => Promise<MatchHistoryContractSubject>): void {
  describe(`MatchHistoryRepository contract: ${name}`, () => {
    let repository: MatchHistoryRepository;
    let seed: (item: Record<string, any>) => Promise<void>;

    beforeEach(async () => {
      ({ repository, seed } = await setUp());
    });

    const ids = (entries: { matchId: string }[]) => entries.map((entry) => entry.matchId);

    it('lists nothing for a user with no matches', async () => {
      expect(await repository.list('alice', undefined, 10)).toEqual([]);
    });

    it("lists the user's matches newest first, and only theirs", async () => {
      await seed(historyItem('m-old', '2026-12-01T10:00:00.000Z'));
      await seed(historyItem('m-new', '2026-12-03T10:00:00.000Z'));
      await seed(historyItem('m-mid', '2026-12-02T10:00:00.000Z'));
      await seed(historyItem('m-bob', '2026-12-04T10:00:00.000Z', () => {}, 'bob'));

      expect(ids(await repository.list('alice', undefined, 10))).toEqual(['m-new', 'm-mid', 'm-old']);
      expect(ids(await repository.list('bob', undefined, 10))).toEqual(['m-bob']);
    });

    it('lists at most the limit, and carries on after a given match', async () => {
      for (const day of [1, 2, 3, 4, 5]) {
        await seed(historyItem(`m${day}`, `2026-12-0${day}T10:00:00.000Z`));
      }

      expect(ids(await repository.list('alice', undefined, 2))).toEqual(['m5', 'm4']);
      expect(ids(await repository.list('alice', { completedAt: '2026-12-04T10:00:00.000Z', matchId: 'm4' }, 2))).toEqual([
        'm3',
        'm2',
      ]);
      expect(ids(await repository.list('alice', { completedAt: '2026-12-02T10:00:00.000Z', matchId: 'm2' }, 2))).toEqual([
        'm1',
      ]);
    });

    it('lists each match as its summary, without the legs', async () => {
      await seed(historyItem('m1', '2026-12-01T10:00:00.000Z'));

      expect(await repository.list('alice', undefined, 10)).toEqual([
        {
          matchId: 'm1',
          completedAt: '2026-12-01T10:00:00.000Z',
          ...historyItem('m1', '2026-12-01T10:00:00.000Z').summary,
        },
      ]);
    });

    it('finds one of the user\'s matches, with its legs', async () => {
      const item = historyItem('m1', '2026-12-01T10:00:00.000Z');
      await seed(item);

      expect(await repository.find('alice', 'm1')).toEqual({
        matchId: 'm1',
        completedAt: '2026-12-01T10:00:00.000Z',
        ...item.summary,
        legs: item.legs,
      });
    });

    it("finds nothing for an unknown match, or someone else's", async () => {
      await seed(historyItem('m1', '2026-12-01T10:00:00.000Z', () => {}, 'bob'));

      expect(await repository.find('alice', 'missing')).toBeUndefined();
      expect(await repository.find('alice', 'm1')).toBeUndefined();
    });

    it('reads a match stored without legs (completed by an older UI) as having none', async () => {
      await seed(historyItem('m1', '2026-12-01T10:00:00.000Z', (item) => delete item.legs));

      expect((await repository.find('alice', 'm1'))?.legs).toEqual([]);
    });
  });
}
