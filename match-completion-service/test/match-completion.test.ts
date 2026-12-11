import { beforeEach, describe, expect, it } from 'vitest';
import {
  EMPTY_LIFETIME_STATS,
  type LifetimeStats,
  MAX_SAVE_ATTEMPTS,
  VersionConflictError,
  applyMatchStats,
  persistMatchStats,
} from '../src/match-completion';
import type { GameMode, MatchState } from '../src/match-state';
import { FakeUserRepository } from './support/fake-user-repository';

function statsWith(overrides: Partial<LifetimeStats>): LifetimeStats {
  return { ...EMPTY_LIFETIME_STATS, ...overrides };
}

function match(gameMode: GameMode, startingScore: number, initiatorLegs: number, challengedLegs: number): MatchState {
  const noStats = {
    name: 'Challenged',
    location: null,
    highestCheckout: 0,
    bestLeg: 0,
    oneHundredCount: 0,
    oneHundredAndFortyCount: 0,
    oneHundredAndEightyCount: 0,
    totalMatchScore: 0,
    totalMatchDartsThrown: 0,
    firstNineScore: 0,
    firstNineDartsThrown: 0,
    dartsAtDouble: 0,
    doublesHit: 0,
  };
  return {
    matchId: 'match-123',
    matchStatus: 'COMPLETED',
    gameMode,
    initialStartingScore: startingScore,
    totalLegs: 3,
    initiatorUserMatchState: {
      subject: 'initiator-sub',
      name: 'Initiator',
      location: 'GB',
      legsWon: initiatorLegs,
      highestCheckout: 100,
      bestLeg: 15,
      oneHundredCount: 3,
      oneHundredAndFortyCount: 2,
      oneHundredAndEightyCount: 1,
      totalMatchDartsThrown: 40,
      totalMatchScore: 1000,
      firstNineScore: 540,
      firstNineDartsThrown: 27,
      dartsAtDouble: 10,
      doublesHit: 2,
    },
    challengedUserMatchState: { ...noStats, subject: 'challenged-sub', legsWon: challengedLegs },
    legs: [],
  };
}

describe('persistMatchStats', () => {
  let repository: FakeUserRepository;

  beforeEach(() => {
    repository = new FakeUserRepository();
  });

  it('local match updates only the initiator and initialises missing stats', async () => {
    repository.add('initiator-sub');
    repository.add('challenged-sub');

    await persistMatchStats(match('LOCAL', 501, 2, 1), repository);

    expect(repository.stats('initiator-sub')).toEqual({
      gamesPlayed: 1,
      gamesWon: 1,
      highestCheckout: 100,
      bestLeg: 15,
      oneHundredPlusScores: 3,
      oneHundredFortyPlusScores: 2,
      oneHundredEightyScores: 1,
      numberOfDartsThrown: 40,
      totalScore: 1000,
      firstNineScore: 540,
      firstNineDartsThrown: 27,
      dartsAtDouble: 10,
      doublesHit: 2,
    });
    expect(repository.findCalls).not.toContain('challenged-sub');
    expect(repository.stats('challenged-sub')).toBeUndefined();
  });

  it('remote match updates both users with the correct winner', async () => {
    repository.add('initiator-sub');
    repository.add('challenged-sub');

    await persistMatchStats(match('REMOTE', 501, 1, 2), repository);

    expect(repository.stats('initiator-sub')).toMatchObject({ gamesPlayed: 1, gamesWon: 0 });
    expect(repository.stats('challenged-sub')).toMatchObject({ gamesPlayed: 1, gamesWon: 1 });
  });

  it('a draw counts as a challenger win', async () => {
    repository.add('initiator-sub');
    repository.add('challenged-sub');

    await persistMatchStats(match('REMOTE', 501, 1, 1), repository);

    expect(repository.stats('initiator-sub')).toMatchObject({ gamesWon: 0 });
    expect(repository.stats('challenged-sub')).toMatchObject({ gamesWon: 1 });
  });

  it('existing stats are accumulated and only improved records replaced', async () => {
    repository.add(
      'initiator-sub',
      statsWith({
        highestCheckout: 150,
        bestLeg: 12,
        numberOfDartsThrown: 100,
        totalScore: 2000,
        firstNineScore: 1000,
        firstNineDartsThrown: 54,
        dartsAtDouble: 20,
        doublesHit: 5,
      }),
    );

    await persistMatchStats(match('AI', 501, 2, 0), repository);

    expect(repository.stats('initiator-sub')).toMatchObject({
      highestCheckout: 150, // 100 this match is not higher
      bestLeg: 12, // 15 darts this match is not better
      numberOfDartsThrown: 140,
      totalScore: 3000,
      firstNineScore: 1540,
      firstNineDartsThrown: 81,
      dartsAtDouble: 30,
      doublesHit: 7,
    });
  });

  it('best leg is only recorded for 501 matches', async () => {
    repository.add('initiator-sub');

    await persistMatchStats(match('LOCAL', 301, 2, 1), repository);

    expect(repository.stats('initiator-sub')?.bestLeg).toBe(0);
  });

  it('missing user is skipped without failing', async () => {
    await expect(persistMatchStats(match('REMOTE', 501, 2, 1), repository)).resolves.toBeUndefined();

    expect(repository.saveCalls).toHaveLength(0);
  });

  it('conflict is retried against the latest copy', async () => {
    repository.add('initiator-sub', statsWith({ gamesPlayed: 5 }), 1);
    let firstSave = true;
    repository.beforeSave = (subject) => {
      if (firstSave) {
        firstSave = false;
        // Another write lands between our read and our write: the retry must start from it.
        repository.add(subject, statsWith({ gamesPlayed: 7 }), 2);
      }
    };

    await persistMatchStats(match('LOCAL', 501, 2, 1), repository);

    expect(repository.saveCalls.map((call) => call.readVersion)).toEqual([1, 2]);
    expect(repository.stats('initiator-sub')?.gamesPlayed).toBe(8);
    expect(repository.users.get('initiator-sub')?.version).toBe(3);
  });

  it('gives up after 3 attempts and throws', async () => {
    repository.add('initiator-sub');
    // Someone else writes the user before every one of our saves.
    repository.beforeSave = (subject) => repository.add(subject, undefined, repository.users.get(subject)!.version! + 1);

    await expect(persistMatchStats(match('LOCAL', 501, 2, 1), repository)).rejects.toBeInstanceOf(
      VersionConflictError,
    );

    expect(repository.saveCalls).toHaveLength(MAX_SAVE_ATTEMPTS);
  });

  it('other errors are not retried', async () => {
    repository.add('initiator-sub');
    repository.beforeSave = () => {
      throw new Error('dynamodb unavailable');
    };

    await expect(persistMatchStats(match('LOCAL', 501, 2, 1), repository)).rejects.toThrow('dynamodb unavailable');

    expect(repository.saveCalls).toHaveLength(1);
  });

  it('remote match with no challenged subject fails before writing anything', async () => {
    repository.add('initiator-sub');
    const matchState = match('REMOTE', 501, 2, 1);
    matchState.challengedUserMatchState.subject = null;

    await expect(persistMatchStats(matchState, repository)).rejects.toThrow('no challenged user subject');

    expect(repository.saveCalls).toHaveLength(0);
  });

  it('local match with no challenged subject is fine', async () => {
    repository.add('initiator-sub');
    const matchState = match('LOCAL', 501, 2, 1);
    matchState.challengedUserMatchState.subject = null;

    await persistMatchStats(matchState, repository);

    expect(repository.stats('initiator-sub')?.gamesPlayed).toBe(1);
  });

  describe('records', () => {
    it('a higher checkout replaces the stored one', async () => {
      repository.add('initiator-sub', statsWith({ highestCheckout: 80 }));

      await persistMatchStats(match('LOCAL', 501, 2, 1), repository);

      expect(repository.stats('initiator-sub')?.highestCheckout).toBe(100);
    });

    it('a better (shorter) best leg replaces the stored one', async () => {
      repository.add('initiator-sub', statsWith({ bestLeg: 18 }));

      await persistMatchStats(match('LOCAL', 501, 2, 1), repository);

      expect(repository.stats('initiator-sub')?.bestLeg).toBe(15);
    });

    it('a match with no best leg recorded (0) keeps the stored one', async () => {
      repository.add('initiator-sub', statsWith({ bestLeg: 12 }));
      const matchState = match('LOCAL', 501, 2, 1);
      matchState.initiatorUserMatchState.bestLeg = 0;

      await persistMatchStats(matchState, repository);

      expect(repository.stats('initiator-sub')?.bestLeg).toBe(12);
    });
  });

  it("remote match applies each player's own stats to that player", async () => {
    repository.add('initiator-sub');
    repository.add('challenged-sub');
    const matchState = match('REMOTE', 501, 1, 2);
    matchState.challengedUserMatchState = {
      subject: 'challenged-sub',
      name: 'Challenged',
      location: 'York',
      legsWon: 2,
      highestCheckout: 64,
      bestLeg: 21,
      oneHundredCount: 5,
      oneHundredAndFortyCount: 4,
      oneHundredAndEightyCount: 2,
      totalMatchDartsThrown: 55,
      totalMatchScore: 1400,
      firstNineScore: 600,
      firstNineDartsThrown: 24,
      dartsAtDouble: 8,
      doublesHit: 2,
    };

    await persistMatchStats(matchState, repository);

    expect(repository.stats('initiator-sub')).toEqual({
      gamesPlayed: 1,
      gamesWon: 0,
      highestCheckout: 100,
      bestLeg: 15,
      oneHundredPlusScores: 3,
      oneHundredFortyPlusScores: 2,
      oneHundredEightyScores: 1,
      numberOfDartsThrown: 40,
      totalScore: 1000,
      firstNineScore: 540,
      firstNineDartsThrown: 27,
      dartsAtDouble: 10,
      doublesHit: 2,
    });
    expect(repository.stats('challenged-sub')).toEqual({
      gamesPlayed: 1,
      gamesWon: 1,
      highestCheckout: 64,
      bestLeg: 21,
      oneHundredPlusScores: 5,
      oneHundredFortyPlusScores: 4,
      oneHundredEightyScores: 2,
      numberOfDartsThrown: 55,
      totalScore: 1400,
      firstNineScore: 600,
      firstNineDartsThrown: 24,
      dartsAtDouble: 8,
      doublesHit: 2,
    });
  });

  it('remote match with a missing initiator still updates the challenged user', async () => {
    repository.add('challenged-sub');

    await persistMatchStats(match('REMOTE', 501, 2, 1), repository);

    expect(repository.stats('challenged-sub')).toMatchObject({ gamesPlayed: 1, gamesWon: 0 });
  });

  describe('a match applied more than once (redelivery)', () => {
    it('each save records the matchId', async () => {
      repository.add('initiator-sub');
      repository.add('challenged-sub');

      await persistMatchStats(match('REMOTE', 501, 2, 1), repository);

      expect(repository.saveCalls.map((call) => call.matchId)).toEqual(['match-123', 'match-123']);
      expect(repository.users.get('initiator-sub')?.lastAppliedMatchId).toBe('match-123');
      expect(repository.users.get('challenged-sub')?.lastAppliedMatchId).toBe('match-123');
    });

    it('a redelivered match is not counted twice', async () => {
      repository.add('initiator-sub');

      await persistMatchStats(match('LOCAL', 501, 2, 1), repository);
      await persistMatchStats(match('LOCAL', 501, 2, 1), repository);

      expect(repository.stats('initiator-sub')).toMatchObject({ gamesPlayed: 1, gamesWon: 1, totalScore: 1000 });
      expect(repository.saveCalls).toHaveLength(1);
    });

    it("remote match: when the challenged player's save fails, the retry counts the initiator once", async () => {
      repository.add('initiator-sub');
      repository.add('challenged-sub');
      let failChallenged = true;
      repository.beforeSave = (subject) => {
        if (subject === 'challenged-sub' && failChallenged) {
          failChallenged = false;
          throw new Error('dynamodb unavailable');
        }
      };

      await expect(persistMatchStats(match('REMOTE', 501, 2, 1), repository)).rejects.toThrow('dynamodb unavailable');
      expect(repository.stats('initiator-sub')?.gamesPlayed).toBe(1);
      expect(repository.stats('challenged-sub')).toBeUndefined();

      // SQS redelivers the message.
      await persistMatchStats(match('REMOTE', 501, 2, 1), repository);

      expect(repository.stats('initiator-sub')).toMatchObject({ gamesPlayed: 1, gamesWon: 1 });
      expect(repository.stats('challenged-sub')).toMatchObject({ gamesPlayed: 1, gamesWon: 0 });
      expect(repository.saveCalls.map((call) => call.subject)).toEqual([
        'initiator-sub',
        'challenged-sub',
        'challenged-sub',
      ]);
    });

    it('after a conflict, the re-read sees the match was applied meanwhile and stops', async () => {
      repository.add('initiator-sub', statsWith({ gamesPlayed: 5 }), 1);
      repository.beforeSave = (subject) => {
        // Another delivery of the same match lands between our read and our write.
        repository.add(subject, statsWith({ gamesPlayed: 6 }), 2, 'match-123');
        repository.beforeSave = () => {};
      };

      await persistMatchStats(match('LOCAL', 501, 2, 1), repository);

      expect(repository.saveCalls).toHaveLength(1);
      expect(repository.stats('initiator-sub')?.gamesPlayed).toBe(6);
    });

    it('a different match is applied after an earlier one', async () => {
      repository.add('initiator-sub', statsWith({ gamesPlayed: 3 }), 4, 'match-earlier');

      await persistMatchStats(match('LOCAL', 501, 2, 1), repository);

      expect(repository.stats('initiator-sub')?.gamesPlayed).toBe(4);
      expect(repository.users.get('initiator-sub')?.lastAppliedMatchId).toBe('match-123');
    });

    it('a match with no matchId is applied to a user with no marker yet, each time it arrives', async () => {
      repository.add('initiator-sub', undefined, 1);
      const matchState = match('LOCAL', 501, 2, 1);
      matchState.matchId = null;

      await persistMatchStats(matchState, repository);
      await persistMatchStats(matchState, repository);

      expect(repository.stats('initiator-sub')?.gamesPlayed).toBe(2);
    });

    it('a match with no matchId cannot be recognised, so a redelivery is counted again', async () => {
      repository.add('initiator-sub', undefined, 1, 'match-earlier');
      const matchState = match('LOCAL', 501, 2, 1);
      matchState.matchId = null;

      await persistMatchStats(matchState, repository);
      await persistMatchStats(matchState, repository);

      expect(repository.stats('initiator-sub')?.gamesPlayed).toBe(2);
      // The earlier marker is kept, not cleared.
      expect(repository.users.get('initiator-sub')?.lastAppliedMatchId).toBe('match-earlier');
    });
  });
});

describe('applyMatchStats', () => {
  it('returns new stats and does not modify the stored ones', () => {
    const current = statsWith({ gamesPlayed: 2, highestCheckout: 40, bestLeg: 20 });
    const before = structuredClone(current);

    const next = applyMatchStats(current, match('LOCAL', 501, 2, 1).initiatorUserMatchState, 501, true);

    expect(current).toEqual(before);
    expect(next).not.toBe(current);
    expect(next).toMatchObject({ gamesPlayed: 3, highestCheckout: 100, bestLeg: 15 });
  });
});
