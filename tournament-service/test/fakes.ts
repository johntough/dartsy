import type { CreatorNames } from '../src/creator-names';
import { type TournamentKey, type TournamentRepository, type TournamentSummary, toSummary } from '../src/tournament';
import type { StoredTournament } from '../src/tournament-bracket';
import type { Rng } from '../src/tournament-draw';
import type { Venue } from '../src/venue';

/** Players' names by subject. */
export class FakeCreatorNames implements CreatorNames {
  readonly names = new Map<string, string>();

  async findName(idpSubject: string): Promise<string | undefined> {
    return this.names.get(idpSubject);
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
 */
export class FakeTournamentRepository implements TournamentRepository {
  readonly tournaments = new Map<string, StoredTournament>();
  readonly venueItems = new Map<string, Venue>();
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

/** Fake randomness: hands out the given numbers in turn, then 0s. */
export function fixedRng(...values: number[]): Rng {
  return () => values.shift() ?? 0;
}
