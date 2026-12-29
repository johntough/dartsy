import { type StoredCode, hashCode, isUsable } from '@dartsy/shared/creation-codes';
import type { CreatorNames } from '@dartsy/shared/creator-names';
import {
  type Administrator,
  type CreateLeagueRequest,
  type CreateSeasonRequest,
  type Invitation,
  type LeagueSummary,
  type Listing,
  type PlayedDivision,
  type SeasonStatus,
  type StoredDivision,
  type StoredLeague,
  type StoredPlayOff,
  type StoredResult,
  type StoredSeason,
  listingOf,
  nameOrder,
  toSummary,
} from '../src/league';
import type { FreeWeek } from '../src/fixture-rules';
import type { CodeUse, LeagueRepository } from '../src/league-service';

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
/** Test code `n`, from 1 to 9. A league is asked for with the first. */
export const codeOf = (n: number) => `L-0000-0000-000${n}`;
export const hashOf = (n: number) => hashCode(codeOf(n), 'league')!;

/** A code as made: usable at any time a test runs or pretends to. */
export function storedCode(change: Partial<StoredCode> = {}): StoredCode {
  return { kind: 'league', note: 'EWDL', createdAt: '2026-01-01T00:00:00.000Z', validUntil: '2999-01-01T00:00:00.000Z', ...change };
}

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
    rules: (change.divisions ?? DIVISIONS).map(() => RULES),
    code: codeOf(1),
    ...change,
  };
}

export function createSeasonRequest(change: Partial<CreateSeasonRequest> = {}): CreateSeasonRequest {
  return {
    seasonId: SEASON_ID,
    name: '2027',
    startDate: '2027-01-04',
    divisions: DIVISIONS,
    rules: (change.divisions ?? DIVISIONS).map(() => RULES),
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
    invitations: [],
    setup: { divisions: DIVISIONS, rules: [RULES, RULES] },
    seasons: [],
    seasonsAllowed: 1,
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
    rules: RULES,
    teams: DIVISIONS[division - 1]!.map((name, index) => ({ teamId: `t${index + 1}`, name })),
    fixtures: [],
    freeWeeks: [],
    version: 1,
    ...change,
  };
}

/** Test fixture `n`, home against away. */
export function fixture(n: number, home = 't1', away = 't2', date = '2027-01-04') {
  return { fixtureId: `fixture${n}`, date, homeId: home, awayId: away };
}

/** Test free week `n`: a break, or a team's. */
export function freeWeek(n: number, date = '2027-01-11', teamId?: string): FreeWeek {
  const common = { freeWeekId: `freewee${n}`, date };
  return teamId === undefined ? { ...common, kind: 'break', title: 'Christmas break', description: '' } : { ...common, kind: 'team', teamId };
}

/** Test fixture `n`'s result: 7-5 to the home team unless changed. */
export function storedResult(n: number, change: Partial<StoredResult> = {}): StoredResult {
  return {
    leagueId: LEAGUE_ID,
    seasonId: SEASON_ID,
    division: 1,
    fixtureId: `fixture${n}`,
    score: { home: 7, away: 5 },
    oneEighties: [],
    checkouts: [],
    bestLegs: [],
    changeId: `change-${n}`,
    changedBy: 'Alice',
    changedAt: '2027-01-04T22:00:00.000Z',
    ...change,
  };
}

/** Test play-off `n`: Division 1's first two teams, unless changed, still to be played. */
export function storedPlayOff(n: number, change: Partial<StoredPlayOff> = {}): StoredPlayOff {
  return {
    leagueId: LEAGUE_ID,
    seasonId: SEASON_ID,
    playOffId: `playoff${n}`,
    title: 'Play-off',
    date: '2027-05-03',
    bestOf: 13,
    homeId: '1/t1',
    awayId: '1/t2',
    venue: null,
    result: null,
    changeId: `change-${n}`,
    changedBy: 'Alice',
    changedAt: '2027-05-01T12:00:00.000Z',
    ...change,
  };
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
  /** Leagues' IDs by the hash of an invitation's code. */
  readonly invitations = new Map<string, string>();
  readonly seasons = new Map<string, StoredSeason>();
  readonly divisions = new Map<string, StoredDivision>();
  readonly results = new Map<string, StoredResult>();
  readonly playOffs = new Map<string, StoredPlayOff>();
  /** By their hashes. */
  readonly codes = new Map<string, StoredCode>();
  /** Which finds asked for a strongly consistent read: the fake is always consistent. */
  readonly finds: { what: 'league' | 'season' | 'division' | 'playOffs'; consistent: boolean }[] = [];
  /** Run once, before the next write: another change getting in first. */
  beforeWrite: (() => void) | undefined;

  private interrupt(): void {
    const run = this.beforeWrite;
    this.beforeWrite = undefined;
    run?.();
  }

  async create(league: StoredLeague, code: CodeUse): Promise<'created' | 'idTaken' | 'codeRefused' | 'addressTaken'> {
    this.interrupt();
    if (this.leagues.has(league.leagueId)) return 'idTaken';
    if (!this.canUse(code)) return 'codeRefused';
    if (this.addresses.has(league.addresses[0]!)) return 'addressTaken';
    this.useCode(code, league.leagueId);
    this.store(league);
    return 'created';
  }

  /** Puts a league there, as if it had been created. */
  store(league: StoredLeague): void {
    this.addresses.set(league.addresses[0]!, league.leagueId);
    this.put(league);
  }

  async findCode(codeHash: string): Promise<StoredCode | undefined> {
    return this.codes.get(codeHash);
  }

  private canUse({ codeHash, usedAt }: CodeUse): boolean {
    return isUsable(this.codes.get(codeHash), usedAt);
  }

  private useCode({ codeHash, usedAt }: CodeUse, usedFor: string): void {
    this.codes.set(codeHash, { ...this.codes.get(codeHash)!, usedAt, usedFor });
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

  async findPlayedDivision(leagueId: string, seasonId: string, division: number, consistent = false): Promise<PlayedDivision | undefined> {
    const stored = await this.findDivision(leagueId, seasonId, division, consistent);
    if (stored === undefined) return undefined;
    const prefix = `${divisionKey(leagueId, seasonId, division)}/`;
    const results = [...this.results].filter(([key]) => key.startsWith(prefix)).map(([, result]) => structuredClone(result));
    return { division: stored, results };
  }

  async createSeason(
    league: StoredLeague,
    expectedVersion: number,
    season: StoredSeason,
    divisions: StoredDivision[],
    code?: CodeUse,
  ): Promise<'created' | 'stale' | 'codeRefused'> {
    this.interrupt();
    if (!this.isAt(league, expectedVersion) || this.storedSeason(season) !== undefined) return 'stale';
    if (code !== undefined) {
      if (!this.canUse(code)) return 'codeRefused';
      this.useCode(code, `${season.leagueId}/${season.seasonId}`);
    }
    this.put(league);
    this.putSeason(season);
    divisions.forEach((division) => this.putDivision(division));
    return 'created';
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

  async saveResult(result: StoredResult, expectedChangeId: string | null): Promise<boolean> {
    return this.changeResult(result, expectedChangeId, expectedChangeId === null ? 1 : 0, (key) =>
      this.results.set(key, structuredClone(result)),
    );
  }

  async clearResult(result: StoredResult): Promise<boolean> {
    return this.changeResult(result, result.changeId, -1, (key) => this.results.delete(key));
  }

  private changeResult(result: StoredResult, expectedChangeId: string | null, count: number, change: (key: string) => void): boolean {
    this.interrupt();
    const key = `${divisionKey(result.leagueId, result.seasonId, result.division)}/${result.fixtureId}`;
    const season = this.storedSeason(result);
    if (season?.status !== 'live' || (this.results.get(key)?.changeId ?? null) !== expectedChangeId) return false;
    season.resultCount += count;
    season.version++;
    change(key);
    return true;
  }

  async findPlayOffs(leagueId: string, seasonId: string, consistent = false): Promise<StoredPlayOff[]> {
    this.finds.push({ what: 'playOffs', consistent });
    const prefix = `${seasonKey(leagueId, seasonId)}/`;
    return [...this.playOffs].filter(([key]) => key.startsWith(prefix)).map(([, playOff]) => structuredClone(playOff));
  }

  async savePlayOff(playOff: StoredPlayOff, expectedChangeId: string | null): Promise<boolean> {
    return this.changePlayOff(playOff, expectedChangeId, (key) => this.playOffs.set(key, structuredClone(playOff)));
  }

  async deletePlayOff(playOff: StoredPlayOff): Promise<boolean> {
    return this.changePlayOff(playOff, playOff.changeId, (key) => this.playOffs.delete(key));
  }

  private changePlayOff(playOff: StoredPlayOff, expectedChangeId: string | null, change: (key: string) => void): boolean {
    this.interrupt();
    const key = `${seasonKey(playOff.leagueId, playOff.seasonId)}/${playOff.playOffId}`;
    const season = this.storedSeason(playOff);
    if (season?.status !== 'complete' || (this.playOffs.get(key)?.changeId ?? null) !== expectedChangeId) return false;
    season.version++;
    change(key);
    return true;
  }

  async replaceTeams(league: StoredLeague, expectedVersion: number, division: StoredDivision, expectedDivisionVersion: number): Promise<boolean> {
    this.interrupt();
    if (!this.isAt(league, expectedVersion) || this.storedDivision(division)?.version !== expectedDivisionVersion) return false;
    this.put(league);
    this.putDivision(division);
    return true;
  }

  async findIdByInvitation(codeHash: string): Promise<string | undefined> {
    return this.invitations.get(codeHash);
  }

  async addInvitation(league: StoredLeague, expectedVersion: number, { codeHash }: Invitation): Promise<boolean> {
    const isSaved = this.replaceLeague(league, expectedVersion);
    if (isSaved) this.invitations.set(codeHash, league.leagueId);
    return isSaved;
  }

  async removeInvitation(league: StoredLeague, expectedVersion: number, { codeHash }: Invitation): Promise<boolean> {
    const isSaved = this.replaceLeague(league, expectedVersion);
    if (isSaved) this.invitations.delete(codeHash);
    return isSaved;
  }

  // findByAdministrator reads the leagues themselves here, so there's nothing else to store.
  async addAdministrator(league: StoredLeague, expectedVersion: number, _: Administrator): Promise<boolean> {
    return this.replaceLeague(league, expectedVersion);
  }

  async removeAdministrator(league: StoredLeague, expectedVersion: number, _: Administrator): Promise<boolean> {
    return this.replaceLeague(league, expectedVersion);
  }

  async replaceChangedBy(leagueId: string, name: string, replacement: string): Promise<void> {
    for (const result of [...this.results.values(), ...this.playOffs.values()]) {
      if (result.leagueId === leagueId && result.changedBy === name) result.changedBy = replacement;
    }
  }

  private replaceLeague(league: StoredLeague, expectedVersion: number): boolean {
    this.interrupt();
    if (!this.isAt(league, expectedVersion)) return false;
    this.put(league);
    return true;
  }

  /** How many items deleteSomeContents deletes in one go. */
  static readonly BATCH = 25;

  async deleteSomeContents(leagueId: string): Promise<boolean> {
    const under = (items: Map<string, unknown>) =>
      [...items.keys()].filter((key) => key.startsWith(leagueId)).map((key) => () => items.delete(key));
    const deletes = [...under(this.seasons), ...under(this.divisions), ...under(this.results), ...under(this.playOffs)];
    deletes.slice(0, FakeLeagueRepository.BATCH).forEach((run) => run());
    return deletes.length > FakeLeagueRepository.BATCH;
  }

  async delete(league: StoredLeague): Promise<boolean> {
    this.interrupt();
    if (!this.isAt(league, league.version)) return false;
    this.leagues.delete(league.leagueId);
    league.addresses.forEach((address) => this.addresses.delete(address));
    league.invitations.forEach(({ codeHash }) => this.invitations.delete(codeHash));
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
