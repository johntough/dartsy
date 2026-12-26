import type { CreatorNames } from '@dartsy/shared/creator-names';
import {
  type CreateLeagueRequest,
  type CreateSeasonRequest,
  type LeagueSummary,
  type Listing,
  type SeasonStatus,
  type StoredDivision,
  type StoredLeague,
  type StoredSeason,
  listingOf,
  nameOrder,
  toSummary,
} from '../src/league';
import type { LeagueRepository } from '../src/league-service';

/** Players' names by subject. */
export class FakeCreatorNames implements CreatorNames {
  readonly names = new Map<string, string>();

  async findName(idpSubject: string): Promise<string | undefined> {
    return this.names.get(idpSubject);
  }
}

/** A UUID for test number `n`. */
export function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

export const LEAGUE_ID = uuid(1);
export const SEASON_ID = uuid(101);
export const RULES = { bestOf: 12, win: 3, draw: 1 };
export const DIVISIONS = [
  ['Red Lion', 'Crown', 'Plough'],
  ['Railway', 'Swan'],
];

export function createLeagueRequest(change: Partial<CreateLeagueRequest> = {}): CreateLeagueRequest {
  return {
    leagueId: LEAGUE_ID,
    name: 'East Leeds Darts',
    description: 'Mondays',
    address: 'ewdl',
    isPublic: true,
    divisions: DIVISIONS,
    rules: RULES,
    ...change,
  };
}

export function createSeasonRequest(change: Partial<CreateSeasonRequest> = {}): CreateSeasonRequest {
  return {
    seasonId: SEASON_ID,
    name: '2027',
    startDate: '2027-01-04',
    divisions: DIVISIONS,
    rules: RULES,
    expectedVersion: 1,
    ...change,
  };
}

/** Alice's league as stored, with no season yet. */
export function storedLeague(change: Partial<StoredLeague> = {}): StoredLeague {
  return {
    leagueId: LEAGUE_ID,
    name: 'East Leeds Darts',
    description: 'Mondays',
    addresses: ['ewdl'],
    isPublic: true,
    administrators: [{ adminId: uuid(901), subject: 'alice', name: 'Alice', isCreator: true }],
    setup: { divisions: DIVISIONS, rules: RULES },
    seasons: [],
    createdAt: '2026-12-26T12:00:00.000Z',
    version: 1,
    ...change,
  };
}

/** A season as its league lists it. */
export function listedSeason(status: SeasonStatus, change: Partial<StoredLeague['seasons'][number]> = {}) {
  return { seasonId: SEASON_ID, name: '2027', startDate: '2027-01-04', status, divisionCount: 2, teamCount: 5, ...change };
}

export function storedSeason(change: Partial<StoredSeason> = {}): StoredSeason {
  return {
    leagueId: LEAGUE_ID,
    seasonId: SEASON_ID,
    name: '2027',
    startDate: '2027-01-04',
    status: 'draft',
    rules: RULES,
    fixtureCounts: [0, 0],
    resultCount: 0,
    version: 1,
    ...change,
  };
}

export function storedDivision(division: number, change: Partial<StoredDivision> = {}): StoredDivision {
  return {
    leagueId: LEAGUE_ID,
    seasonId: SEASON_ID,
    division,
    teams: DIVISIONS[division - 1]!.map((name, index) => ({ teamId: `t${index + 1}`, name })),
    fixtures: [],
    version: 1,
    ...change,
  };
}

/** Test fixture `n`, home against away. */
export function fixture(n: number, home = 't1', away = 't2', date = '2027-01-04') {
  return { fixtureId: `fixture${n}`, date, homeId: home, awayId: away };
}

const seasonKey = (leagueId: string, seasonId: string) => `${leagueId}/${seasonId}`;
const divisionKey = (leagueId: string, seasonId: string, division: number) => `${leagueId}/${seasonId}/${division}`;

/**
 * An in-memory leagues table with the same rules as DynamoDbLeagueRepository (league-repository-contract.ts runs the same
 * tests against both).
 */
export class FakeLeagueRepository implements LeagueRepository {
  readonly leagues = new Map<string, StoredLeague>();
  readonly addresses = new Map<string, string>();
  readonly seasons = new Map<string, StoredSeason>();
  readonly divisions = new Map<string, StoredDivision>();
  /** Which finds asked for a strongly consistent read: the fake is always consistent. */
  readonly finds: { what: 'league' | 'season' | 'division'; consistent: boolean }[] = [];
  /** Run once, before the next write: another change getting in first. */
  beforeWrite: (() => void) | undefined;

  private interrupt(): void {
    const run = this.beforeWrite;
    this.beforeWrite = undefined;
    run?.();
  }

  async create(league: StoredLeague): Promise<'created' | 'idTaken' | 'addressTaken'> {
    this.interrupt();
    if (this.leagues.has(league.leagueId)) return 'idTaken';
    if (this.addresses.has(league.addresses[0]!)) return 'addressTaken';
    this.addresses.set(league.addresses[0]!, league.leagueId);
    this.put(league);
    return 'created';
  }

  async findIdByAddress(address: string): Promise<string | undefined> {
    return this.addresses.get(address);
  }

  async find(leagueId: string, consistent = false): Promise<StoredLeague | undefined> {
    this.finds.push({ what: 'league', consistent });
    return structuredClone(this.leagues.get(leagueId));
  }

  async replace(league: StoredLeague, expectedVersion: number, newAddress?: string): Promise<'replaced' | 'stale' | 'addressTaken'> {
    this.interrupt();
    if (!this.isAt(league, expectedVersion)) return 'stale';
    if (newAddress !== undefined) {
      if (this.addresses.has(newAddress)) return 'addressTaken';
      this.addresses.set(newAddress, league.leagueId);
    }
    this.put(league);
    return 'replaced';
  }

  async list(listing: Listing): Promise<LeagueSummary[]> {
    return [...this.leagues.values()]
      .filter((league) => listingOf(league) === listing)
      .sort((a, b) => (nameOrder(a) < nameOrder(b) ? -1 : 1))
      .map(toSummary);
  }

  async findByAdministrator(subject: string): Promise<StoredLeague[]> {
    const runs = (league: StoredLeague) => league.administrators.some((administrator) => administrator.subject === subject);
    return structuredClone([...this.leagues.values()].filter(runs));
  }

  async findSeason(leagueId: string, seasonId: string, consistent = false): Promise<StoredSeason | undefined> {
    this.finds.push({ what: 'season', consistent });
    return structuredClone(this.seasons.get(seasonKey(leagueId, seasonId)));
  }

  async findDivision(leagueId: string, seasonId: string, division: number, consistent = false): Promise<StoredDivision | undefined> {
    this.finds.push({ what: 'division', consistent });
    return structuredClone(this.divisions.get(divisionKey(leagueId, seasonId, division)));
  }

  async createSeason(league: StoredLeague, expectedVersion: number, season: StoredSeason, divisions: StoredDivision[]): Promise<boolean> {
    this.interrupt();
    if (!this.isAt(league, expectedVersion) || this.storedSeason(season) !== undefined) return false;
    this.put(league);
    this.putSeason(season);
    divisions.forEach((division) => this.putDivision(division));
    return true;
  }

  async replaceSeason(league: StoredLeague, expectedVersion: number, season: StoredSeason, expectedSeasonVersion: number): Promise<boolean> {
    this.interrupt();
    if (!this.isAt(league, expectedVersion) || this.storedSeason(season)?.version !== expectedSeasonVersion) return false;
    this.put(league);
    this.putSeason(season);
    return true;
  }

  async deleteSeason(league: StoredLeague, expectedVersion: number, season: StoredSeason): Promise<boolean> {
    this.interrupt();
    if (!this.isAt(league, expectedVersion) || this.storedSeason(season)?.version !== season.version) return false;
    this.put(league);
    this.seasons.delete(seasonKey(season.leagueId, season.seasonId));
    season.fixtureCounts.forEach((_, index) => this.divisions.delete(divisionKey(season.leagueId, season.seasonId, index + 1)));
    return true;
  }

  async saveFixtures(division: StoredDivision, expectedVersion: number, status: SeasonStatus): Promise<boolean> {
    this.interrupt();
    const season = this.storedSeason(division);
    if (season?.status !== status || this.storedDivision(division)?.version !== expectedVersion) return false;
    season.fixtureCounts[division.division - 1] = division.fixtures.length;
    season.version++;
    this.putDivision(division);
    return true;
  }

  async replaceTeams(league: StoredLeague, expectedVersion: number, division: StoredDivision, expectedDivisionVersion: number): Promise<boolean> {
    this.interrupt();
    if (!this.isAt(league, expectedVersion) || this.storedDivision(division)?.version !== expectedDivisionVersion) return false;
    this.put(league);
    this.putDivision(division);
    return true;
  }

  /** How many items deleteSomeContents deletes in one go. */
  static readonly BATCH = 25;

  async deleteSomeContents(leagueId: string): Promise<boolean> {
    const under = (items: Map<string, unknown>) =>
      [...items.keys()].filter((key) => key.startsWith(leagueId)).map((key) => () => items.delete(key));
    const deletes = [...under(this.seasons), ...under(this.divisions)];
    deletes.slice(0, FakeLeagueRepository.BATCH).forEach((run) => run());
    return deletes.length > FakeLeagueRepository.BATCH;
  }

  async delete(league: StoredLeague): Promise<boolean> {
    this.interrupt();
    if (!this.isAt(league, league.version)) return false;
    this.leagues.delete(league.leagueId);
    league.addresses.forEach((address) => this.addresses.delete(address));
    return true;
  }

  private isAt = ({ leagueId }: StoredLeague, version: number) => this.leagues.get(leagueId)?.version === version;
  private put = (league: StoredLeague) => this.leagues.set(league.leagueId, structuredClone(league));
  private storedSeason = ({ leagueId, seasonId }: { leagueId: string; seasonId: string }) =>
    this.seasons.get(seasonKey(leagueId, seasonId));
  private putSeason = (season: StoredSeason) =>
    this.seasons.set(seasonKey(season.leagueId, season.seasonId), structuredClone(season));
  private storedDivision = ({ leagueId, seasonId, division }: StoredDivision) =>
    this.divisions.get(divisionKey(leagueId, seasonId, division));
  private putDivision = (division: StoredDivision) =>
    this.divisions.set(divisionKey(division.leagueId, division.seasonId, division.division), structuredClone(division));
}
