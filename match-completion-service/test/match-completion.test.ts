import { beforeEach, describe, expect, it } from 'vitest';
import {
  EMPTY_LIFETIME_STATS,
  type LifetimeStats,
  MAX_SAVE_ATTEMPTS,
  type StoredUser,
  type UserRepository,
  VersionConflictError,
  persistMatchStats,
} from '../src/match-completion';
import type { GameMode, MatchState } from '../src/match-state';

/** In-memory users with the same version rule as the DynamoDB repository. */
class FakeUserRepository implements UserRepository {
  readonly users = new Map<string, StoredUser>();
  readonly findCalls: string[] = [];
  readonly saveCalls: { subject: string; stats: LifetimeStats; readVersion: number | undefined }[] = [];
  /** Run before each save; lets a test change the stored user "concurrently" or force a failure. */
  beforeSave: (subject: string) => void = () => {};

  async findById(subject: string): Promise<StoredUser | undefined> {
    this.findCalls.push(subject);
    const user = this.users.get(subject);
    return user && structuredClone(user);
  }

  async saveLifetimeStats(subject: string, stats: LifetimeStats, readVersion: number | undefined): Promise<void> {
    this.saveCalls.push({ subject, stats: structuredClone(stats), readVersion });
    this.beforeSave(subject);
    const user = this.users.get(subject);
    if (user === undefined || user.version !== readVersion) {
      throw new VersionConflictError(subject);
    }
    this.users.set(subject, { ...user, lifetimeStats: structuredClone(stats), version: (readVersion ?? 0) + 1 });
  }

  add(subject: string, lifetimeStats?: LifetimeStats, version = 1): void {
    this.users.set(subject, { idpSubject: subject, lifetimeStats, version });
  }

  stats(subject: string): LifetimeStats | undefined {
    return this.users.get(subject)?.lifetimeStats;
  }
}

function statsWith(overrides: Partial<LifetimeStats>): LifetimeStats {
  return { ...EMPTY_LIFETIME_STATS, ...overrides };
}

function match(gameMode: GameMode, startingScore: number, initiatorLegs: number, challengedLegs: number): MatchState {
  const noStats = {
    highestCheckout: 0,
    bestLeg: 0,
    oneHundredCount: 0,
    oneHundredAndFortyCount: 0,
    oneHundredAndEightyCount: 0,
    totalMatchScore: 0,
    totalMatchDartsThrown: 0,
  };
  return {
    matchId: 'match-123',
    matchStatus: 'COMPLETED',
    gameMode,
    initialStartingScore: startingScore,
    initiatorUserMatchState: {
      subject: 'initiator-sub',
      legsWon: initiatorLegs,
      highestCheckout: 100,
      bestLeg: 15,
      oneHundredCount: 3,
      oneHundredAndFortyCount: 2,
      oneHundredAndEightyCount: 1,
      totalMatchDartsThrown: 40,
      totalMatchScore: 1000,
    },
    challengedUserMatchState: { ...noStats, subject: 'challenged-sub', legsWon: challengedLegs },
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
      statsWith({ highestCheckout: 150, bestLeg: 12, numberOfDartsThrown: 100, totalScore: 2000 }),
    );

    await persistMatchStats(match('AI', 501, 2, 0), repository);

    expect(repository.stats('initiator-sub')).toMatchObject({
      highestCheckout: 150, // 100 this match is not higher
      bestLeg: 12, // 15 darts this match is not better
      numberOfDartsThrown: 140,
      totalScore: 3000,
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
});
