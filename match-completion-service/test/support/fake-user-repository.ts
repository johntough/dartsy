import {
  type LifetimeStats,
  type StoredUser,
  type UserRepository,
  VersionConflictError,
} from '../../src/match-completion';

/**
 * In-memory users with the same version rule as the DynamoDB repository. user-repository-contract.ts runs the same
 * tests against both, so the two can't drift apart.
 */
export class FakeUserRepository implements UserRepository {
  readonly users = new Map<string, StoredUser>();
  readonly findCalls: string[] = [];
  readonly saveCalls: {
    subject: string;
    stats: LifetimeStats;
    readVersion: number | undefined;
    matchId: string | undefined;
  }[] = [];
  /** Run before each save; lets a test change the stored user "concurrently" or force a failure. */
  beforeSave: (subject: string) => void = () => {};

  async findById(subject: string): Promise<StoredUser | undefined> {
    this.findCalls.push(subject);
    const user = this.users.get(subject);
    return user && structuredClone(user);
  }

  async saveLifetimeStats(
    subject: string,
    stats: LifetimeStats,
    readVersion: number | undefined,
    matchId: string | undefined,
  ): Promise<void> {
    this.saveCalls.push({ subject, stats: structuredClone(stats), readVersion, matchId });
    this.beforeSave(subject);
    const user = this.users.get(subject);
    if (user === undefined || user.version !== readVersion) {
      throw new VersionConflictError(subject);
    }
    this.users.set(subject, {
      ...user,
      lifetimeStats: structuredClone(stats),
      version: (readVersion ?? 0) + 1,
      lastAppliedMatchId: matchId ?? user.lastAppliedMatchId,
    });
  }

  add(
    subject: string,
    lifetimeStats?: LifetimeStats,
    version: number | undefined = 1,
    lastAppliedMatchId?: string,
  ): void {
    this.users.set(subject, { idpSubject: subject, lifetimeStats, version, lastAppliedMatchId });
  }

  stats(subject: string): LifetimeStats | undefined {
    return this.users.get(subject)?.lifetimeStats;
  }
}
