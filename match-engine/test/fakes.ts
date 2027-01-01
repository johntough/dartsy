import { type MatchState, MatchStateSchema, type ProfileUpdate, legsPlayed } from '@dartsy/shared/match-state';
import { fixtureJson } from '@dartsy/shared/testing/fixtures';
import {
  type HistoryKey,
  type MatchHistoryDetail,
  type MatchHistoryEntry,
  type MatchHistoryRepository,
  toDetail,
  toEntry,
} from '../src/match-history';
import type { MatchCompletionPublisher, MatchRepository } from '../src/match-service';
import type { Bobs27Message, Bobs27Publisher } from '../src/bobs-27';
import type { CricketMessage, CricketPublisher } from '../src/cricket';
import {
  type CricketHistoryEntry,
  type CricketHistoryRepository,
  toBestMpr,
  toCricketEntry,
} from '../src/cricket-history';
import type { Finish121Message, Finish121Publisher } from '../src/finish-121';
import {
  type BestCheckout,
  type Finish121HistoryEntry,
  type Finish121HistoryRepository,
  toBestCheckout,
  toFinish121Entry,
} from '../src/finish-121-history';
import {
  type Bobs27HistoryEntry,
  type Bobs27HistoryRepository,
  toBestScore,
  toBobs27Entry,
} from '../src/bobs-27-history';
import type { RoundTheBoardMessage, RoundTheBoardPublisher } from '../src/round-the-board';
import {
  BEST_GAME_ID,
  type RoundTheBoardHistoryEntry,
  type RoundTheBoardHistoryKey,
  type RoundTheBoardHistoryRepository,
  toBest,
  toRoundTheBoardEntry,
} from '../src/round-the-board-history';
import type { NewUser, StoredUser, UserRepository } from '../src/user-repository';
import type { CognitoUserInfo, UserInfoClient } from '../src/user-service';

// The match fixtures are shared's: its tests of the match's shape and rules read them too.
export { fixtureJson, fixtureText } from '@dartsy/shared/testing/fixtures';

/** A parsed match from stored-match.json, with optional changes. */
export function storedMatch(change: (json: Record<string, any>) => void = () => {}): MatchState {
  const json = fixtureJson('stored-match.json');
  change(json);
  return MatchStateSchema.parse(json);
}

/**
 * Sets each player's legs won in a match's JSON, with totals a real match could have (see match-rules.ts): each leg
 * won adds the starting score and 15 darts to what the player has scored in the current leg. Optionally sets the
 * status too, e.g. COMPLETED once a player has the legs to win.
 */
export function playLegs(
  json: Record<string, any>,
  initiatorLegs: number,
  challengedLegs: number,
  status?: 'IN_PROGRESS' | 'COMPLETED',
): void {
  for (const [key, legs] of [
    ['initiatorUserMatchState', initiatorLegs],
    ['challengedUserMatchState', challengedLegs],
  ] as const) {
    const player = json[key];
    player.legsWon = legs;
    player.totalMatchScore = (player.totalMatchScore ?? 0) + legs * json.initialStartingScore;
    player.totalMatchDartsThrown = (player.totalMatchDartsThrown ?? 0) + legs * 15;
  }
  if (status !== undefined) {
    json.matchStatus = status;
  }
}

/**
 * An in-memory matches table with the same save rule as DynamoDbMatchRepository (match-repository-contract.ts runs
 * the same tests against both). Saves are deep copies, so later changes to a saved object don't leak in.
 */
export class FakeMatchRepository implements MatchRepository {
  readonly matches = new Map<string, MatchState>();
  /** Every save that was written. */
  readonly saved: MatchState[] = [];
  /** Saves attempted, including those the save rule rejected: a service check that makes one needless is a write. */
  saveCalls = 0;
  /** Run before each save is checked; lets a test land another save "concurrently". */
  beforeSave: (matchState: MatchState) => void = () => {};

  async findById(matchId: string): Promise<MatchState | undefined> {
    const match = this.matches.get(matchId);
    return match === undefined ? undefined : structuredClone(match);
  }

  async save(matchState: MatchState): Promise<boolean> {
    this.saveCalls++;
    this.beforeSave(matchState);
    const stored = this.matches.get(matchState.matchId!);
    if (stored !== undefined && (stored.matchStatus === 'COMPLETED' || legsPlayed(stored) > legsPlayed(matchState))) {
      return false;
    }
    const copy = structuredClone(matchState);
    this.saved.push(copy);
    this.matches.set(copy.matchId!, copy);
    return true;
  }
}

export class FakePublisher implements MatchCompletionPublisher {
  readonly published: MatchState[] = [];
  /** Set to make publishing fail, as the real publisher does when SQS is unavailable. */
  failWith: Error | undefined;

  async publishMatchComplete(matchState: MatchState): Promise<void> {
    if (this.failWith !== undefined) {
      throw this.failWith;
    }
    this.published.push(structuredClone(matchState));
  }
}

/** Records what would go to the round-the-board-complete queue: every practice game's messages. */
export class FakeRoundTheBoardPublisher
  implements RoundTheBoardPublisher, Bobs27Publisher, Finish121Publisher, CricketPublisher
{
  readonly published: (RoundTheBoardMessage | Bobs27Message | Finish121Message | CricketMessage)[] = [];
  /** Set to make publishing fail, as the real publisher does when SQS is unavailable. */
  failWith: Error | undefined;

  async publishRoundTheBoardComplete(message: RoundTheBoardMessage): Promise<void> {
    this.publish(message);
  }

  async publishBobs27Complete(message: Bobs27Message): Promise<void> {
    this.publish(message);
  }

  async publishFinish121Complete(message: Finish121Message): Promise<void> {
    this.publish(message);
  }

  async publishCricketComplete(message: CricketMessage): Promise<void> {
    this.publish(message);
  }

  private publish(message: RoundTheBoardMessage | Bobs27Message | Finish121Message | CricketMessage): void {
    if (this.failWith !== undefined) {
      throw this.failWith;
    }
    this.published.push(structuredClone(message));
  }
}

/** An in-memory users table with the same rules as DynamoDbUserRepository. */
export class FakeUserRepository implements UserRepository {
  readonly users = new Map<string, StoredUser>();
  readonly created: NewUser[] = [];
  findByIdCalls = 0;
  /** Set to simulate a concurrent sign-in creating the user between our read and our create. */
  createdConcurrently: StoredUser | undefined;

  async findById(idpSubject: string): Promise<StoredUser | undefined> {
    this.findByIdCalls++;
    const user = this.users.get(idpSubject);
    return user === undefined ? undefined : structuredClone(user);
  }

  async create(user: NewUser): Promise<boolean> {
    if (this.createdConcurrently !== undefined) {
      this.users.set(user.idpSubject, this.createdConcurrently);
      this.createdConcurrently = undefined;
    }
    if (this.users.has(user.idpSubject)) {
      return false;
    }
    this.created.push(structuredClone(user));
    this.users.set(user.idpSubject, { ...user, location: null, lifetimeStats: null, tournamentEmails: true });
    return true;
  }

  async updateProfile(idpSubject: string, update: ProfileUpdate): Promise<boolean> {
    const user = this.users.get(idpSubject);
    if (user === undefined) {
      return false;
    }
    this.users.set(idpSubject, { ...user, name: update.name, location: update.location });
    return true;
  }

  async setTournamentEmails(idpSubject: string, isOn: boolean): Promise<boolean> {
    const user = this.users.get(idpSubject);
    if (user === undefined) return false;
    this.users.set(idpSubject, { ...user, tournamentEmails: isOn });
    return true;
  }

  async delete(idpSubject: string): Promise<void> {
    this.users.delete(idpSubject);
  }
}

/** Answers with the given user info, or fails if none is set; records the tokens it was called with. */
export class FakeUserInfoClient implements UserInfoClient {
  readonly tokens: string[] = [];
  constructor(public info: CognitoUserInfo | undefined = { email: 'alice@example.com', name: 'Alice' }) {}

  async fetch(accessToken: string): Promise<CognitoUserInfo> {
    this.tokens.push(accessToken);
    if (this.info === undefined) {
      throw new Error('userInfo unavailable');
    }
    return this.info;
  }
}

/**
 * A match history item as match-completion-service stores it (spec: game-history, D5), with optional changes: Alice's
 * 2-1 win over Bob in a best of 3 from 501, completed at `completedAt`.
 */
export function historyItem(
  matchId: string,
  completedAt: string,
  change: (item: Record<string, any>) => void = () => {},
  idpSubject = 'alice',
): Record<string, any> {
  const player = (name: string, location: string, legsWon: number) => ({
    name,
    location,
    legsWon,
    highestCheckout: 120,
    bestLeg: 15,
    oneHundredAndEightyCount: 1,
    oneHundredAndFortyCount: 2,
    oneHundredCount: 3,
    totalMatchScore: 1242,
    totalMatchDartsThrown: 39,
    firstNineScore: 600,
    firstNineDartsThrown: 27,
  });
  const item = {
    idpSubject,
    matchId,
    completedAt,
    summary: {
      initialStartingScore: 501,
      totalLegs: 3,
      won: true,
      opponentIsBot: false,
      player: player('Alice', 'GB', 2),
      opponent: player('Bob', 'none', 1),
    },
    legs: [{ starter: 'initiator', winner: 'initiator', checkoutDarts: 2, initiator: [501], challenged: [] }],
    version: 1,
  };
  change(item);
  return item;
}

/**
 * An in-memory match history table with the same reads as DynamoDbMatchHistoryRepository
 * (match-history-repository-contract.ts runs the same tests against both). Holds items as stored; the list reads only
 * what the index projects (keys and summary), as the real one does.
 */
export class FakeMatchHistoryRepository implements MatchHistoryRepository {
  readonly items: Record<string, any>[] = [];

  /** Stores an item as match-completion-service would. */
  async seed(item: Record<string, any>): Promise<void> {
    this.items.push(structuredClone(item));
  }

  async list(idpSubject: string, after: HistoryKey | undefined, limit: number): Promise<MatchHistoryEntry[]> {
    const newestFirst = this.items
      .filter((item) => item.idpSubject === idpSubject)
      .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
    const start =
      after === undefined
        ? 0
        : newestFirst.findIndex((item) => item.completedAt === after.completedAt && item.matchId === after.matchId) + 1;
    return newestFirst
      .slice(start, start + limit)
      .map(({ idpSubject: _, matchId, completedAt, summary }) => toEntry({ idpSubject, matchId, completedAt, summary }));
  }

  async find(idpSubject: string, matchId: string): Promise<MatchHistoryDetail | undefined> {
    const item = this.items.find((stored) => stored.idpSubject === idpSubject && stored.matchId === matchId);
    return item === undefined ? undefined : toDetail(structuredClone(item));
  }
}

/**
 * A finished Round the Board game as match-completion-service stores it: Alice's, unless `idpSubject` says otherwise.
 * Every double hit at the first dart, except double 20, which took `lastDouble` darts.
 */
export function roundTheBoardItem(
  gameId: string,
  completedAt: string,
  idpSubject = 'alice',
  lastDouble = 1,
): Record<string, any> {
  const dartsPerDouble = [...Array(19).fill(1), lastDouble];
  return { idpSubject, gameId, completedAt, totalDarts: 19 + lastDouble, dartsPerDouble, version: 1 };
}

/** A player's personal best item, as match-completion-service keeps it. */
export function roundTheBoardBest(bestTotalDarts: number, idpSubject = 'alice'): Record<string, any> {
  return { idpSubject, gameId: BEST_GAME_ID, bestTotalDarts };
}

/** The items of a practice game's history table, queried as its repositories query DynamoDB. */
class FakePracticeHistory {
  readonly items: Record<string, any>[] = [];

  /** Stores an item as match-completion-service would. */
  async seed(item: Record<string, any>): Promise<void> {
    this.items.push(structuredClone(item));
  }

  protected query(idpSubject: string, after: RoundTheBoardHistoryKey | undefined, limit: number): Record<string, any>[] {
    // As the index: only items with a completedAt, so not the personal best.
    const newestFirst = this.items
      .filter((item) => item.idpSubject === idpSubject && item.completedAt !== undefined)
      .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
    const start =
      after === undefined
        ? 0
        : newestFirst.findIndex((item) => item.completedAt === after.completedAt && item.gameId === after.gameId) + 1;
    return structuredClone(newestFirst.slice(start, start + limit));
  }

  protected bestItem(idpSubject: string): Record<string, any> | undefined {
    return this.items.find((item) => item.idpSubject === idpSubject && item.gameId === BEST_GAME_ID);
  }
}

/** An in-memory Round the Board history table with the same rules as DynamoDbRoundTheBoardHistoryRepository. */
export class FakeRoundTheBoardHistoryRepository extends FakePracticeHistory implements RoundTheBoardHistoryRepository {
  async list(
    idpSubject: string,
    after: RoundTheBoardHistoryKey | undefined,
    limit: number,
  ): Promise<RoundTheBoardHistoryEntry[]> {
    return this.query(idpSubject, after, limit).map(toRoundTheBoardEntry);
  }

  async best(idpSubject: string): Promise<number | null> {
    return toBest(this.bestItem(idpSubject));
  }
}

/** A finished Bob's 27 game as match-completion-service stores it: a bust at double 5, on -3. Alice's unless said. */
export function bobs27Item(gameId: string, completedAt: string, idpSubject = 'alice'): Record<string, any> {
  return { idpSubject, gameId, completedAt, score: -3, hitsPerDouble: [0, 0, 0, 0, 0], version: 1 };
}

/** A player's personal best item for Bob's 27, as match-completion-service keeps it. */
export function bobs27Best(bestScore: number, idpSubject = 'alice'): Record<string, any> {
  return { idpSubject, gameId: BEST_GAME_ID, bestScore };
}

/** An in-memory Bob's 27 history table with the same rules as DynamoDbBobs27HistoryRepository. */
export class FakeBobs27HistoryRepository extends FakePracticeHistory implements Bobs27HistoryRepository {
  async list(
    idpSubject: string,
    after: RoundTheBoardHistoryKey | undefined,
    limit: number,
  ): Promise<Bobs27HistoryEntry[]> {
    return this.query(idpSubject, after, limit).map(toBobs27Entry);
  }

  async best(idpSubject: string): Promise<number | null> {
    return toBestScore(this.bestItem(idpSubject));
  }
}

/** A finished 121 Finish game as match-completion-service stores it: 121 at the second attempt. Alice's unless said. */
export function finish121Item(gameId: string, completedAt: string, idpSubject = 'alice'): Record<string, any> {
  return { idpSubject, gameId, completedAt, highestCheckout: 121, attemptsToHighest: 2, attempts: [0, 6, 0], version: 1 };
}

/** A player's personal best item for 121 Finish, as match-completion-service keeps it. */
export function finish121Best({ checkout, attempts }: BestCheckout, idpSubject = 'alice'): Record<string, any> {
  return { idpSubject, gameId: BEST_GAME_ID, bestCheckout: checkout, bestAttempts: attempts };
}

/** An in-memory 121 Finish history table with the same rules as DynamoDbFinish121HistoryRepository. */
export class FakeFinish121HistoryRepository extends FakePracticeHistory implements Finish121HistoryRepository {
  async list(
    idpSubject: string,
    after: RoundTheBoardHistoryKey | undefined,
    limit: number,
  ): Promise<Finish121HistoryEntry[]> {
    return this.query(idpSubject, after, limit).map(toFinish121Entry);
  }

  async best(idpSubject: string): Promise<BestCheckout | null> {
    return toBestCheckout(this.bestItem(idpSubject));
  }
}

/** A finished Cricket game as match-completion-service stores it: won in 8 darts against level 3. Alice's unless said. */
export function cricketItem(gameId: string, completedAt: string, idpSubject = 'alice'): Record<string, any> {
  return {
    idpSubject,
    gameId,
    completedAt,
    botLevel: 3,
    firstThrower: 'player',
    won: true,
    darts: 8,
    marks: 21,
    points: 0,
    botPoints: 0,
    visits: [['T20', 'T19', 'T18'], ['M', 'M', 'M'], ['T17', 'T16', 'T15'], ['M', 'M', 'M'], ['D25', 'S25']],
    version: 1,
  };
}

/** A player's personal best item for Cricket, as match-completion-service keeps it: MPR in hundredths. */
export function cricketBest(bestMprHundredths: number, idpSubject = 'alice'): Record<string, any> {
  return { idpSubject, gameId: BEST_GAME_ID, bestMprHundredths };
}

/** An in-memory Cricket history table with the same rules as DynamoDbCricketHistoryRepository. */
export class FakeCricketHistoryRepository extends FakePracticeHistory implements CricketHistoryRepository {
  async list(idpSubject: string, after: RoundTheBoardHistoryKey | undefined, limit: number): Promise<CricketHistoryEntry[]> {
    return this.query(idpSubject, after, limit).map(toCricketEntry);
  }

  async best(idpSubject: string): Promise<number | null> {
    return toBestMpr(this.bestItem(idpSubject));
  }
}
