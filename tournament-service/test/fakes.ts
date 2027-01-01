import { type StoredCode, isUsable } from '@dartsy/shared/creation-codes';
import { legsPlayed } from '@dartsy/shared/match-state';
import { type BoardMatch, legsOf } from '../src/board-match';
import type { LiveEvent, LivePublisher } from '../src/board-live';
import type { BoardRepository, BoardWrite, PairedBoard, VisitsWrite } from '../src/board-service';
import type { CreatorNames } from '@dartsy/shared/creator-names';
import { type DiscardedScores, type ListRange, type TournamentRepository, type TournamentSummary, startOrder, toSummary } from '../src/tournament';
import { type GroupStage, undrawnStage } from '../src/group-setup';
import type { BoardStatus, Result, Scoring, StoredTournament, TournamentStatus } from '../src/tournament-bracket';
import { groupsOf } from '../src/tournament-matches';
import type { Rng } from '../src/tournament-draw';
import type { Venue } from '../src/venue';

/** Players' names by subject. */
export class FakeCreatorNames implements CreatorNames {
  readonly names = new Map<string, string>();

  async findName(idpSubject: string): Promise<string | undefined> {
    return this.names.get(idpSubject);
  }
}

/** A tournament as stored, with optional changes: 4 players, drawn, no results, Alice's, at The Crown. */
export function storedTournament(change: Partial<StoredTournament> = {}): StoredTournament {
  return {
    tournamentId: '00000000-0000-4000-8000-000000000001',
    creatorSubject: 'alice',
    creatorName: 'Alice',
    name: 'Friday Knockout',
    venueKey: 'the-crown',
    venueName: 'The Crown',
    createdAt: '2026-12-01T12:00:00.000Z',
    startsAt: '2026-12-01T19:00:00.000Z',
    format: { kind: 'fixed', bestOf: 5 },
    lines: ['Ann', 'Bob', 'Cat', 'Dan'],
    results: [null, null, null],
    playerCount: 4,
    status: 'inProgress',
    version: 1,
    ...change,
  };
}

/** The same before its draw. */
export function undrawnTournament(change: Partial<StoredTournament> = {}): StoredTournament {
  const players = change.players ?? ['Ann', 'Bob', 'Cat', 'Dan'];
  return storedTournament({ players, playerCount: players.length, lines: [], results: [], status: 'upcoming', ...change });
}

/** Scoring on 2 boards at 501, nothing on them, with optional changes. */
export function scoringOf(change: Partial<Scoring> = {}): Scoring {
  return { startingScore: 501, boardCount: 2, schedule: {}, held: [], scored: [], corrected: [], ...change };
}

/**
 * 8 players in 2 groups of 4, top 2 to the semi-finals, drawn, with optional changes. Matches 0 to 2 are the knockout's, 3
 * to 8 Group 1's and 9 to 14 Group 2's. Ann to Dan are in seats 0 to 3, Eve to Hal in 4 to 7.
 */
export function groupTournament(change: Partial<StoredTournament> = {}, stage: Partial<GroupStage> = {}): StoredTournament {
  const groups = [['Ann', 'Bob', 'Cat', 'Dan'], ['Eve', 'Fay', 'Gus', 'Hal']];
  return storedTournament({
    groupStage: { ...undrawnStage({ maxPlayers: 24, groupCount: 2, advancing: 2, bestOf: 3 }), groups, ...stage },
    lines: [],
    results: Array(15).fill(null),
    playerCount: 8,
    scoring: scoringOf({ liveViewing: true }),
    ...change,
  });
}

/** Its results with every group match won 2-0 by the player drawn higher, so each group finishes in the order of its seats. */
export function groupsPlayed(tournament: StoredTournament): (Result | null)[] {
  const results = [...tournament.results];
  for (const { matches } of groupsOf(tournament.groupStage!, results)) {
    for (const { match, top, bottom } of matches) results[match.index] = top < bottom ? { top: 2, bottom: 0 } : { top: 0, bottom: 2 };
  }
  return results;
}

/** A code as made, with optional changes: usable at any time a test runs or pretends to. */
export function storedCode(change: Partial<StoredCode> = {}): StoredCode {
  return { kind: 'tournament', note: 'The Crown', createdAt: '2026-01-01T00:00:00.000Z', validUntil: '2999-01-01T00:00:00.000Z', ...change };
}

/** A tournament ID for test number `n`. */
export function tournamentId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

/**
 * In-memory tournaments and venues tables with the same rules as DynamoDbTournamentRepository
 * (tournament-repository-contract.ts runs the same tests against both). Lists return only what the indexes project.
 */
export class FakeTournamentRepository implements TournamentRepository {
  readonly tournaments = new Map<string, StoredTournament>();
  readonly venueItems = new Map<string, Venue>();
  /** Each tournament's boards and the numbers of its matches with scores, by its ID. Tests put them there. */
  readonly boardItems = new Map<string, BoardStatus[]>();
  readonly matchScores = new Map<string, number[]>();
  /** Codes to create a tournament with, by their hashes. */
  readonly codes = new Map<string, StoredCode>();

  async create(tournament: StoredTournament, codeHash: string): Promise<'created' | 'idTaken' | 'codeRefused'> {
    if (this.tournaments.has(tournament.tournamentId)) return 'idTaken';
    const code = this.codes.get(codeHash);
    if (code === undefined || !isUsable(code, tournament.createdAt)) return 'codeRefused';
    this.codes.set(codeHash, { ...code, usedAt: tournament.createdAt, usedFor: tournament.tournamentId });
    this.store(tournament);
    return 'created';
  }

  async findCode(codeHash: string): Promise<StoredCode | undefined> {
    return this.codes.get(codeHash);
  }

  /** Puts a tournament there, as if it had been created. */
  store(tournament: StoredTournament): void {
    this.tournaments.set(tournament.tournamentId, structuredClone(tournament));
    const venue = this.venueItems.get(tournament.venueKey);
    this.venueItems.set(tournament.venueKey, {
      venueKey: tournament.venueKey,
      displayName: venue?.displayName ?? tournament.venueName,
      tournamentCount: (venue?.tournamentCount ?? 0) + 1,
      lastTournamentAt: tournament.createdAt,
    });
  }

  /** Every find, and whether it asked for a strongly consistent read: the fake is always consistent. */
  readonly finds: { tournamentId: string; consistent: boolean }[] = [];

  async find(id: string, consistent = false): Promise<StoredTournament | undefined> {
    this.finds.push({ tournamentId: id, consistent });
    const tournament = this.tournaments.get(id);
    return tournament === undefined ? undefined : structuredClone(tournament);
  }

  async replace(tournament: StoredTournament, expectedVersion: number, discarded?: DiscardedScores): Promise<boolean> {
    const { tournamentId } = tournament;
    if (this.tournaments.get(tournamentId)?.version !== expectedVersion) return false;
    if (discarded !== undefined) {
      const scores = this.matchScores.get(tournamentId) ?? [];
      this.matchScores.set(tournamentId, scores.filter((index) => index !== discarded.matchIndex));
      for (const item of this.boardItems.get(tournamentId) ?? []) if (item.board === discarded.board) item.live = null;
    }
    this.tournaments.set(tournament.tournamentId, structuredClone(tournament));
    return true;
  }

  /** Who helps to run what: "<subject> <tournamentId>". */
  readonly administrations = new Set<string>();

  async addAdministrator(tournament: StoredTournament, expectedVersion: number, subject: string): Promise<boolean> {
    const isSaved = await this.replace(tournament, expectedVersion);
    if (isSaved) this.administrations.add(`${subject} ${tournament.tournamentId}`);
    return isSaved;
  }

  async removeAdministrator(tournament: StoredTournament, expectedVersion: number, subject: string): Promise<boolean> {
    const isSaved = await this.replace(tournament, expectedVersion);
    if (isSaved) this.administrations.delete(`${subject} ${tournament.tournamentId}`);
    return isSaved;
  }

  async forgetAdministration(tournamentId: string, subject: string): Promise<void> {
    this.administrations.delete(`${subject} ${tournamentId}`);
  }

  async findIdsByAdministrator(subject: string): Promise<string[]> {
    return [...this.administrations].map((one) => one.split(' ')).filter(([who]) => who === subject).map(([, id]) => id!);
  }

  /** Who registered for what, in the same way. */
  readonly registrants = new Set<string>();

  async addRegistration(tournament: StoredTournament, expectedVersion: number, subject: string): Promise<boolean> {
    const isSaved = await this.replace(tournament, expectedVersion);
    if (isSaved) this.registrants.add(`${subject} ${tournament.tournamentId}`);
    return isSaved;
  }

  async removeRegistration(tournament: StoredTournament, expectedVersion: number, subject: string): Promise<boolean> {
    const isSaved = await this.replace(tournament, expectedVersion);
    if (isSaved) this.registrants.delete(`${subject} ${tournament.tournamentId}`);
    return isSaved;
  }

  async forgetRegistration(tournamentId: string, subject: string): Promise<void> {
    this.registrants.delete(`${subject} ${tournamentId}`);
  }

  async findIdsByRegistrant(subject: string): Promise<string[]> {
    return [...this.registrants].map((one) => one.split(' ')).filter(([who]) => who === subject).map(([, id]) => id!);
  }

  /** The tournaments whose boards were read. */
  readonly boardReads: string[] = [];

  async boards(tournamentId: string): Promise<BoardStatus[]> {
    this.boardReads.push(tournamentId);
    return structuredClone(this.boardItems.get(tournamentId) ?? []);
  }

  async deleteScores(tournamentId: string): Promise<void> {
    this.boardItems.delete(tournamentId);
    this.matchScores.delete(tournamentId);
  }

  async delete(tournament: StoredTournament): Promise<void> {
    if (!this.tournaments.delete(tournament.tournamentId)) return;
    for (const { subject } of tournament.administrators ?? []) this.administrations.delete(`${subject} ${tournament.tournamentId}`);
    const venue = this.venueItems.get(tournament.venueKey)!;
    venue.tournamentCount--;
  }

  async findIdsByCreator(subject: string): Promise<string[]> {
    return [...this.tournaments.values()].filter((one) => one.creatorSubject === subject).map((one) => one.tournamentId);
  }

  async listByStatus(status: TournamentStatus, range: ListRange): Promise<TournamentSummary[]> {
    return this.range((tournament) => tournament.status === status, range);
  }

  async listByVenue(venueKey: string, range: ListRange): Promise<TournamentSummary[]> {
    return this.range((tournament) => tournament.venueKey === venueKey, range);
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

  private range(matches: (tournament: StoredTournament) => boolean, { order, from, limit }: ListRange): TournamentSummary[] {
    const direction = order === 'soonestFirst' ? 1 : -1;
    const compare = (a: string, b: string) => (a < b ? -direction : a > b ? direction : 0);
    return [...this.tournaments.values()]
      .filter((tournament) => matches(tournament) && (from === undefined || compare(startOrder(tournament), from) > 0))
      .sort((a, b) => compare(startOrder(a), startOrder(b)))
      .slice(0, limit)
      .map(toSummary);
  }
}

/** A board's hashes, which FakeTournamentRepository's boardItems leave out. */
interface BoardSecrets {
  codeHash?: string;
  expiresAt?: string;
  tokenHash?: string;
}

/**
 * The devices' side of the same tables, with DynamoDbBoardRepository's rules (board-repository-contract.ts runs the same
 * tests against both). Which boards and matches exist is FakeTournamentRepository's, so what it discards is gone here.
 */
export class FakeBoardRepository implements BoardRepository {
  private readonly secrets = new Map<string, BoardSecrets>();
  private readonly matches = new Map<string, BoardMatch>();
  /** Every read and write, by name. */
  readonly calls: string[] = [];
  /** Run before the next saves, one each: another change getting in first. */
  readonly beforeSaves: (() => void | Promise<void>)[] = [];

  constructor(private readonly tournaments: FakeTournamentRepository) {}

  /** Everything stored about boards and matches, to check for secrets. */
  stored(): string {
    return JSON.stringify([[...this.secrets], [...this.matches], [...this.tournaments.boardItems]]);
  }

  async offerPairing(tournamentId: string, board: number, codeHash: string, expiresAt: string): Promise<void> {
    this.calls.push('offerPairing');
    if (this.item(tournamentId, board) === undefined) {
      this.secrets.delete(key(tournamentId, board));
      const items = this.tournaments.boardItems.get(tournamentId) ?? [];
      items.push({ board, paired: false, pairedAt: null, lastSeenAt: null, live: null });
      this.tournaments.boardItems.set(tournamentId, items);
    }
    this.secrets.set(key(tournamentId, board), { ...this.secretsOf(tournamentId, board), codeHash, expiresAt });
  }

  async redeemPairing(tournamentId: string, board: number, codeHash: string, tokenHash: string, now: string): Promise<boolean> {
    this.calls.push('redeemPairing');
    const item = this.item(tournamentId, board);
    const secrets = this.secretsOf(tournamentId, board);
    if (item === undefined || secrets?.codeHash !== codeHash || secrets.expiresAt! <= now) return false;
    this.secrets.set(key(tournamentId, board), { tokenHash });
    Object.assign(item, { paired: true, pairedAt: now, lastSeenAt: now });
    return true;
  }

  async unpair(tournamentId: string, board: number): Promise<void> {
    this.calls.push('unpair');
    this.secrets.delete(key(tournamentId, board));
    const item = this.item(tournamentId, board);
    if (item !== undefined) Object.assign(item, { paired: false, pairedAt: null, lastSeenAt: null });
  }

  async findBoard(tournamentId: string, board: number): Promise<PairedBoard | undefined> {
    this.calls.push('findBoard');
    const item = this.item(tournamentId, board);
    if (item === undefined) return undefined;
    return { tokenHash: this.secretsOf(tournamentId, board)?.tokenHash, lastSeenAt: item.lastSeenAt ?? undefined, live: structuredClone(item.live) };
  }

  async seen(tournamentId: string, board: number, tokenHash: string, now: string): Promise<void> {
    this.calls.push('seen');
    if (this.isPairedWith(tournamentId, board, tokenHash)) this.item(tournamentId, board)!.lastSeenAt = now;
  }

  async findMatch(tournamentId: string, matchIndex: number): Promise<BoardMatch | undefined> {
    this.calls.push('findMatch');
    if (!this.tournaments.matchScores.get(tournamentId)?.includes(matchIndex)) return undefined;
    return structuredClone(this.matches.get(key(tournamentId, matchIndex)));
  }

  async saveMatch({ tournamentId, tokenHash, now, match, isStart, tournament }: BoardWrite): Promise<boolean> {
    this.calls.push('saveMatch');
    await this.beforeSaves.shift()?.();
    const { matchIndex, attempt, board } = match;
    const scores = this.tournaments.matchScores.get(tournamentId) ?? [];
    const stored = scores.includes(matchIndex) ? this.matches.get(key(tournamentId, matchIndex)) : undefined;
    const follows =
      stored?.status === 'live' && stored.attempt === attempt && legsPlayed(stored.match) <= legsPlayed(match.match);
    if (!this.isPairedWith(tournamentId, board, tokenHash) || !(isStart || follows)) return false;
    if (tournament !== undefined && !(await this.tournaments.replace(tournament, tournament.version - 1))) return false;
    this.matches.set(key(tournamentId, matchIndex), structuredClone(match));
    this.tournaments.matchScores.set(tournamentId, [...scores.filter((index) => index !== matchIndex), matchIndex]);
    const live = match.status === 'live' ? { matchIndex, attempt, legs: legsOf(match) } : null;
    Object.assign(this.item(tournamentId, board)!, { lastSeenAt: now, live });
    return true;
  }

  async saveVisits({ tournamentId, board, tokenHash, matchIndex, attempt, legs, currentLeg }: VisitsWrite): Promise<boolean> {
    this.calls.push('saveVisits');
    await this.beforeSaves.shift()?.();
    const live = this.item(tournamentId, board)?.live;
    const isPlaying =
      live?.matchIndex === matchIndex &&
      live.attempt === attempt &&
      live.legs.top === legs.top &&
      live.legs.bottom === legs.bottom &&
      (live.currentLeg === undefined || live.currentLeg.seq < currentLeg.seq);
    if (!this.isPairedWith(tournamentId, board, tokenHash) || !isPlaying) return false;
    live.currentLeg = structuredClone(currentLeg);
    return true;
  }

  private isPairedWith(tournamentId: string, board: number, tokenHash: string): boolean {
    return this.item(tournamentId, board) !== undefined && this.secretsOf(tournamentId, board)?.tokenHash === tokenHash;
  }

  private item(tournamentId: string, board: number): BoardStatus | undefined {
    return this.tournaments.boardItems.get(tournamentId)?.find((item) => item.board === board);
  }

  private secretsOf(tournamentId: string, board: number): BoardSecrets | undefined {
    return this.secrets.get(key(tournamentId, board));
  }
}

const key = (tournamentId: string, n: number) => `${tournamentId}#${n}`;

/** Fake randomness: hands out the given numbers in turn, then 0s. */
export function fixedRng(...values: number[]): Rng {
  return () => values.shift() ?? 0;
}

/** Keeps what would be published, in order (spec: tournament-live-viewing, D9). Fails when asked to. */
export class RecordingPublisher implements LivePublisher {
  readonly events: { tournamentId: string; matchIndex: number; event: LiveEvent }[] = [];
  fails = false;

  async publish(tournamentId: string, matchIndex: number, event: LiveEvent): Promise<void> {
    if (this.fails) throw new Error('AppSync is down');
    this.events.push({ tournamentId, matchIndex, event: structuredClone(event) });
  }

  /** The events' types, in order. */
  types(): string[] {
    return this.events.map(({ event }) => event.type);
  }
}
