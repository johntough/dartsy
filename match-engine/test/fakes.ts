import { readFileSync } from 'node:fs';
import {
  type HistoryKey,
  type MatchHistoryDetail,
  type MatchHistoryEntry,
  type MatchHistoryRepository,
  toDetail,
  toEntry,
} from '../src/match-history';
import type { MatchCompletionPublisher, MatchRepository } from '../src/match-service';
import { type MatchState, MatchStateSchema, type ProfileUpdate, legsPlayed } from '../src/match-state';
import type { RoundTheBoardMessage, RoundTheBoardPublisher } from '../src/round-the-board';
import {
  BEST_GAME_ID,
  type RoundTheBoardHistoryEntry,
  type RoundTheBoardHistoryKey,
  type RoundTheBoardHistoryRepository,
  toBest,
  toRoundTheBoardEntry,
} from '../src/round-the-board-history';
import {
  type SearchPage,
  type TournamentKey,
  type TournamentRepository,
  type TournamentSummary,
  toSummary,
} from '../src/tournament';
import type { StoredTournament } from '../src/tournament-bracket';
import type { Rng } from '../src/tournament-draw';
import type { NewUser, StoredUser, UserRepository } from '../src/user-repository';
import type { Venue } from '../src/venue';
import type { CognitoUserInfo, UserInfoClient } from '../src/user-service';

/** Raw JSON text of a file in test/fixtures. */
export function fixtureText(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
}

/** A fixture as plain JSON, to change before sending or parsing. */
export function fixtureJson(name: string): Record<string, any> {
  return JSON.parse(fixtureText(name));
}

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

/** Records what would go to the round-the-board-complete queue. */
export class FakeRoundTheBoardPublisher implements RoundTheBoardPublisher {
  readonly published: RoundTheBoardMessage[] = [];
  /** Set to make publishing fail, as the real publisher does when SQS is unavailable. */
  failWith: Error | undefined;

  async publishRoundTheBoardComplete(message: RoundTheBoardMessage): Promise<void> {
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
    this.users.set(user.idpSubject, { ...user, location: null, lifetimeStats: null });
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

/** An in-memory Round the Board history table with the same rules as DynamoDbRoundTheBoardHistoryRepository. */
export class FakeRoundTheBoardHistoryRepository implements RoundTheBoardHistoryRepository {
  readonly items: Record<string, any>[] = [];

  /** Stores an item as match-completion-service would. */
  async seed(item: Record<string, any>): Promise<void> {
    this.items.push(structuredClone(item));
  }

  async list(
    idpSubject: string,
    after: RoundTheBoardHistoryKey | undefined,
    limit: number,
  ): Promise<RoundTheBoardHistoryEntry[]> {
    // As the index: only items with a completedAt, so not the personal best.
    const newestFirst = this.items
      .filter((item) => item.idpSubject === idpSubject && item.completedAt !== undefined)
      .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
    const start =
      after === undefined
        ? 0
        : newestFirst.findIndex((item) => item.completedAt === after.completedAt && item.gameId === after.gameId) + 1;
    return newestFirst.slice(start, start + limit).map((item) => toRoundTheBoardEntry(structuredClone(item)));
  }

  async best(idpSubject: string): Promise<number | null> {
    return toBest(this.items.find((item) => item.idpSubject === idpSubject && item.gameId === BEST_GAME_ID));
  }
}

/** A tournament as stored, with optional changes: 4 players, no results, Alice's, at The Crown. */
export function storedTournament(change: Partial<StoredTournament> = {}): StoredTournament {
  return {
    tournamentId: '00000000-0000-4000-8000-000000000001',
    feed: 'ALL',
    creatorSubject: 'alice',
    creatorName: 'Alice',
    name: 'Friday Knockout',
    nameKey: 'friday-knockout',
    venueKey: 'the-crown',
    venueName: 'The Crown',
    createdAt: '2026-12-01T19:00:00.000Z',
    format: { kind: 'fixed', bestOf: 5 },
    lines: ['Ann', 'Bob', 'Cat', 'Dan'],
    results: [null, null, null],
    playerCount: 4,
    status: 'inProgress',
    version: 1,
    ...change,
  };
}

/** A tournament ID for test number `n`. */
export function tournamentId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

/**
 * In-memory tournaments and venues tables with the same rules as DynamoDbTournamentRepository
 * (tournament-repository-contract.ts runs the same tests against both). Lists return only what the indexes project.
 * A search reads `searchPageItems` index items per page, as the real one does when given a Limit.
 */
export class FakeTournamentRepository implements TournamentRepository {
  readonly tournaments = new Map<string, StoredTournament>();
  readonly venueItems = new Map<string, Venue>();
  /** Pages a search has read, over every search. */
  searchPagesRead = 0;

  constructor(private readonly searchPageItems = 1000) {}

  async create(tournament: StoredTournament): Promise<boolean> {
    if (this.tournaments.has(tournament.tournamentId)) return false;
    this.tournaments.set(tournament.tournamentId, structuredClone(tournament));
    const venue = this.venueItems.get(tournament.venueKey);
    this.venueItems.set(tournament.venueKey, {
      venueKey: tournament.venueKey,
      displayName: venue?.displayName ?? tournament.venueName,
      tournamentCount: (venue?.tournamentCount ?? 0) + 1,
      lastTournamentAt: tournament.createdAt,
    });
    return true;
  }

  async find(id: string): Promise<StoredTournament | undefined> {
    const tournament = this.tournaments.get(id);
    return tournament === undefined ? undefined : structuredClone(tournament);
  }

  async replace(tournament: StoredTournament, expectedVersion: number): Promise<boolean> {
    if (this.tournaments.get(tournament.tournamentId)?.version !== expectedVersion) return false;
    this.tournaments.set(tournament.tournamentId, structuredClone(tournament));
    return true;
  }

  async delete(tournament: StoredTournament): Promise<void> {
    if (!this.tournaments.delete(tournament.tournamentId)) return;
    const venue = this.venueItems.get(tournament.venueKey)!;
    venue.tournamentCount--;
  }

  async list(after: TournamentKey | undefined, limit: number): Promise<TournamentSummary[]> {
    return this.after(this.newestFirst(), after).slice(0, limit).map(toSummary);
  }

  async listByVenue(venueKey: string, after: TournamentKey | undefined, limit: number): Promise<TournamentSummary[]> {
    const atVenue = this.newestFirst().filter((tournament) => tournament.venueKey === venueKey);
    return this.after(atVenue, after).slice(0, limit).map(toSummary);
  }

  async search(query: string, after: TournamentKey | undefined, limit: number, maxPages: number): Promise<SearchPage> {
    const found: TournamentSummary[] = [];
    let rest = this.after(this.newestFirst(), after);
    for (let pages = 0; pages < maxPages; pages++) {
      this.searchPagesRead++;
      const page = rest.slice(0, this.searchPageItems);
      rest = rest.slice(this.searchPageItems);
      for (const [i, tournament] of page.entries()) {
        if (!tournament.nameKey.includes(query)) continue;
        found.push(toSummary(tournament));
        if (found.length === limit) {
          const more = i < page.length - 1 || rest.length > 0;
          return { tournaments: found, next: more ? keyOf(tournament) : undefined };
        }
      }
      if (rest.length === 0) return { tournaments: found, next: undefined };
      if (pages === maxPages - 1) return { tournaments: found, next: keyOf(page.at(-1)!) };
    }
    throw new Error('maxPages must be at least 1');
  }

  async findVenue(venueKey: string): Promise<Venue | undefined> {
    const venue = this.venueItems.get(venueKey);
    return venue === undefined ? undefined : { ...venue };
  }

  async venues(): Promise<Venue[]> {
    return [...this.venueItems.values()]
      .sort((a, b) => (a.venueKey < b.venueKey ? -1 : 1))
      .map((venue) => ({ ...venue }));
  }

  private newestFirst(): StoredTournament[] {
    return [...this.tournaments.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  private after(tournaments: StoredTournament[], after: TournamentKey | undefined): StoredTournament[] {
    if (after === undefined) return tournaments;
    // As DynamoDB: carry on after the key, whether or not that tournament still exists.
    return tournaments.filter(
      (t) => t.createdAt < after.createdAt || (t.createdAt === after.createdAt && t.tournamentId < after.tournamentId),
    );
  }
}

function keyOf(tournament: { createdAt: string; tournamentId: string }): TournamentKey {
  return { createdAt: tournament.createdAt, tournamentId: tournament.tournamentId };
}

/** Fake randomness: hands out the given numbers in turn, then 0s. */
export function fixedRng(...values: number[]): Rng {
  return () => values.shift() ?? 0;
}
