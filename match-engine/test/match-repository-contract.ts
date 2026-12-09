import { beforeEach, describe, expect, it } from 'vitest';
import type { MatchRepository } from '../src/match-service';
import { storedMatch } from './fakes';

/**
 * The behaviour MatchService relies on from a MatchRepository. Run against the in-memory fake (unit, fakes.test.ts)
 * and DynamoDbMatchRepository (integration), so the fake the service and handler tests use behaves like the real one.
 */
export function matchRepositoryContract(name: string, setUp: () => Promise<MatchRepository>): void {
  describe(`MatchRepository contract: ${name}`, () => {
    let repository: MatchRepository;

    beforeEach(async () => {
      repository = await setUp();
    });

    const withLegs = (initiatorLegs: number, challengedLegs = 0, status = 'IN_PROGRESS') =>
      storedMatch((json) => {
        json.matchStatus = status;
        json.initiatorUserMatchState.legsWon = initiatorLegs;
        json.challengedUserMatchState.legsWon = challengedLegs;
      });

    it('returns undefined for an unknown match', async () => {
      expect(await repository.findById('missing')).toBeUndefined();
    });

    it('saves a new match and reads it back', async () => {
      expect(await repository.save(withLegs(0))).toBe(true);

      expect(await repository.findById('m1')).toEqual(withLegs(0));
    });

    it('saves a copy with the same legs played (a retried save) or more', async () => {
      await repository.save(withLegs(1));

      expect(await repository.save(withLegs(1))).toBe(true);
      expect(await repository.save(withLegs(1, 1))).toBe(true);
      expect(await repository.findById('m1')).toEqual(withLegs(1, 1));
    });

    it('rejects a copy with fewer legs played, and keeps the stored one', async () => {
      await repository.save(withLegs(1, 1));

      expect(await repository.save(withLegs(1, 0))).toBe(false);
      expect(await repository.findById('m1')).toEqual(withLegs(1, 1));
    });

    it('saves the completing copy, then rejects any other, even with more legs', async () => {
      await repository.save(withLegs(1));

      expect(await repository.save(withLegs(2, 0, 'COMPLETED'))).toBe(true);
      expect(await repository.save(withLegs(2, 1, 'IN_PROGRESS'))).toBe(false);
      expect(await repository.save(withLegs(2, 0, 'COMPLETED'))).toBe(false);
      expect(await repository.findById('m1')).toEqual(withLegs(2, 0, 'COMPLETED'));
    });
  });
}
