import { beforeEach, describe, expect, it } from 'vitest';
import {
  EMPTY_LIFETIME_STATS,
  type LifetimeStats,
  type UserRepository,
  VersionConflictError,
} from '../../src/match-completion';

/** A user as a test sets it up; anything left out is absent from the stored item. */
export interface SeedUser {
  idpSubject: string;
  lifetimeStats?: LifetimeStats;
  version?: number;
  lastAppliedMatchId?: string;
}

export interface ContractSubject {
  repository: UserRepository;
  seed(user: SeedUser): Promise<void>;
}

const FULL_STATS: LifetimeStats = {
  gamesPlayed: 10,
  gamesWon: 6,
  highestCheckout: 121,
  bestLeg: 14,
  oneHundredPlusScores: 30,
  oneHundredFortyPlusScores: 12,
  oneHundredEightyScores: 3,
  numberOfDartsThrown: 600,
  totalScore: 15000,
  firstNineScore: 4200,
  firstNineDartsThrown: 270,
  dartsAtDouble: 40,
  doublesHit: 15,
};

/**
 * The behaviour persistMatchStats relies on from a UserRepository. Run against the in-memory fake (unit) and the
 * DynamoDB repository (integration), so the fake the unit tests use behaves like the real thing.
 */
export function userRepositoryContract(name: string, setUp: () => Promise<ContractSubject>): void {
  describe(`UserRepository contract: ${name}`, () => {
    let repository: UserRepository;
    let seed: (user: SeedUser) => Promise<void>;

    beforeEach(async () => {
      ({ repository, seed } = await setUp());
    });

    it('findById returns nothing for a missing user', async () => {
      expect(await repository.findById('missing')).toBeUndefined();
    });

    it('a registered user has no stats and no applied match yet', async () => {
      await seed({ idpSubject: 'player-1', version: 1 });

      expect(await repository.findById('player-1')).toEqual({
        idpSubject: 'player-1',
        lifetimeStats: undefined,
        version: 1,
        lastAppliedMatchId: undefined,
      });
    });

    it('a save stores the stats and match, and bumps the version', async () => {
      await seed({ idpSubject: 'player-1', version: 1 });

      await repository.saveLifetimeStats('player-1', FULL_STATS, 1, 'match-1');

      expect(await repository.findById('player-1')).toEqual({
        idpSubject: 'player-1',
        lifetimeStats: FULL_STATS,
        version: 2,
        lastAppliedMatchId: 'match-1',
      });
    });

    it('a save without a matchId keeps the last applied match', async () => {
      await seed({ idpSubject: 'player-1', version: 4, lastAppliedMatchId: 'match-1' });

      await repository.saveLifetimeStats('player-1', FULL_STATS, 4, undefined);

      expect(await repository.findById('player-1')).toMatchObject({ version: 5, lastAppliedMatchId: 'match-1' });
    });

    it('a save from an out-of-date version is rejected and changes nothing', async () => {
      const current = { ...EMPTY_LIFETIME_STATS, gamesPlayed: 1 };
      await seed({ idpSubject: 'player-1', version: 2, lifetimeStats: current, lastAppliedMatchId: 'match-1' });

      await expect(repository.saveLifetimeStats('player-1', FULL_STATS, 1, 'match-2')).rejects.toBeInstanceOf(
        VersionConflictError,
      );

      expect(await repository.findById('player-1')).toEqual({
        idpSubject: 'player-1',
        lifetimeStats: current,
        version: 2,
        lastAppliedMatchId: 'match-1',
      });
    });

    it('a save to a user with no version sets it to 1', async () => {
      await seed({ idpSubject: 'player-1' });

      await repository.saveLifetimeStats('player-1', FULL_STATS, undefined, 'match-1');

      expect(await repository.findById('player-1')).toMatchObject({ version: 1, lifetimeStats: FULL_STATS });
    });

    it('a save without a version is rejected once the user has one', async () => {
      await seed({ idpSubject: 'player-1', version: 1 });

      await expect(repository.saveLifetimeStats('player-1', FULL_STATS, undefined, 'match-1')).rejects.toBeInstanceOf(
        VersionConflictError,
      );
    });

    it('a save for a user that does not exist fails and creates nothing', async () => {
      await expect(repository.saveLifetimeStats('missing', FULL_STATS, 1, 'match-1')).rejects.toBeInstanceOf(
        VersionConflictError,
      );
      await expect(repository.saveLifetimeStats('missing', FULL_STATS, undefined, 'match-1')).rejects.toBeInstanceOf(
        VersionConflictError,
      );

      expect(await repository.findById('missing')).toBeUndefined();
    });
  });
}
