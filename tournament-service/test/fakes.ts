import type { CreatorNames } from '../src/creator-names';
import { type DiscardedScores, type ListRange, type TournamentRepository, type TournamentSummary, startOrder, toSummary } from '../src/tournament';
import type { BoardStatus, Scoring, StoredTournament, TournamentStatus } from '../src/tournament-bracket';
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
    const venue = this.venueItems.get(tournament.venueKey)!;
    venue.tournamentCount--;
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

/** Fake randomness: hands out the given numbers in turn, then 0s. */
export function fixedRng(...values: number[]): Rng {
  return () => values.shift() ?? 0;
}
