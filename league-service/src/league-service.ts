import { type StoredCode, hashCode, isUsable } from '@dartsy/shared/creation-codes';
import { DELETED_PLAYER } from '@dartsy/shared/creator-names';
import { badRequest, conflict, forbidden, notFound } from '@dartsy/shared/http';
import { hashSecret, newSecret } from '@dartsy/shared/secrets';
import { z } from 'zod';
import { logger } from './config';
import { byDate, fixtureError, freeWeekError, onlyDatesDiffer, playedPostponement } from './fixture-rules';
import { MAX_PLAY_OFFS, involving, splitSide } from './play-off-rules';
import {
  type Administrator,
  AddressSchema,
  type CheckCodeRequest,
  type CreateLeagueRequest,
  type CreateSeasonRequest,
  type DivisionView,
  type EditLeagueRequest,
  type EditSeasonRequest,
  type Invitation,
  type InvitationView,
  type LeagueSeason,
  type LeagueSummary,
  type LeagueView,
  type Listing,
  MAX_ADMINISTRATORS,
  MAX_INVITATIONS,
  MAX_OLD_ADDRESSES,
  MAX_SEASONS,
  type PlayedDivision,
  type PublicDivision,
  PublicDivisionSchema,
  type PublicLeague,
  PublicLeagueSchema,
  type RemoveTeamRequest,
  type RenameTeamRequest,
  type SaveFixturesRequest,
  type SavePlayOffRequest,
  type SaveResultRequest,
  type SeasonStatus,
  type SeasonStatusRequest,
  type StoredDivision,
  type StoredLeague,
  type StoredPlayOff,
  type StoredResult,
  type StoredSeason,
  administratorFor,
  listingOf,
  nameOrder,
  sameName,
  sidesIn,
  toDivisionView,
  toSummary,
  viewFor,
} from './league';
import { isVoid } from './removal-rules';
import { resultError } from './result-rules';

/*
 * The rules for making and changing leagues, seasons, fixtures and results (spec: leagues). Only a league's administrators can
 * change anything, and only its creator can delete it or choose its administrators. A league or season someone may not see is a 404, whether or not it
 * exists.
 *
 * Every change is made from a version the caller has seen, and saved only if it's still the stored one: a 409 otherwise
 * (D36). A season is changed along with its league, which lists it, so the league's version covers both. A division's
 * fixtures and teams have a version of their own, and each result an ID for its last change.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** A season starts within a year of today (D10). The extra two days cover a leap year, and any time zone. */
const START_RANGE_MS = 367 * DAY_MS;
/** How long one request goes on deleting, or taking a name off leagues: the function has 10 seconds. */
export const DELETE_BUDGET_MS = 5_000;
/** How long an invitation can be used for (D42). */
export const INVITATION_MS = 7 * DAY_MS;
const CODE_BYTES = 32;
/** The length of that in base64url: anything else is refused without a read. */
const CODE = /^[\w-]{43}$/;
/** How often a change that asks for no version is tried, when the league is changed by someone else meanwhile. */
const SAVE_ATTEMPTS = 3;

/** A code to use up, by its hash, and when it's used. */
export interface CodeUse {
  codeHash: string;
  usedAt: string;
}

export interface LeagueRepository {
  /**
   * Stores a new league, with its address and creator, and uses up the code it's made with: all of it or none. A taken
   * ID is said first, so that a resend can find what it made.
   */
  create(league: StoredLeague, code: CodeUse): Promise<'created' | 'idTaken' | 'codeRefused' | 'addressTaken'>;
  /** Strongly consistent: a code can be checked the moment it's made. */
  findCode(codeHash: string): Promise<StoredCode | undefined>;
  /** The ID of the league with an address, or that had it before. */
  findIdByAddress(address: string): Promise<string | undefined>;
  /** Eventually consistent unless `consistent`, as each find is: a change must see what's there now. */
  find(leagueId: string, consistent?: boolean): Promise<StoredLeague | undefined>;
  /** Replaces a league if it's still at `expectedVersion`, claiming an address for it if there's a new one. */
  replace(league: StoredLeague, expectedVersion: number, newAddress?: string): Promise<'replaced' | 'stale' | 'addressTaken'>;
  /** Every league in a list, by name. */
  list(listing: Listing): Promise<LeagueSummary[]>;
  /** Every league someone runs, in no particular order. */
  findByAdministrator(subject: string): Promise<StoredLeague[]>;
  findSeason(leagueId: string, seasonId: string, consistent?: boolean): Promise<StoredSeason | undefined>;
  findDivision(leagueId: string, seasonId: string, division: number, consistent?: boolean): Promise<StoredDivision | undefined>;
  /** A division with its results. */
  findPlayedDivision(leagueId: string, seasonId: string, division: number, consistent?: boolean): Promise<PlayedDivision | undefined>;
  /**
   * Stores a season and its divisions, with the league that now lists it, and uses up a code if it's made with one. Stale
   * if the league has changed.
   */
  createSeason(
    league: StoredLeague,
    expectedVersion: number,
    season: StoredSeason,
    divisions: StoredDivision[],
    code?: CodeUse,
  ): Promise<'created' | 'stale' | 'codeRefused'>;
  /** Replaces a season and its league. False if either has changed, or a division's fixtures or results have. */
  replaceSeason(league: StoredLeague, expectedVersion: number, season: StoredSeason, expectedSeasonVersion: number): Promise<boolean>;
  /** Deletes a season and its divisions, with the league that no longer lists it. False as replaceSeason. */
  deleteSeason(league: StoredLeague, expectedVersion: number, season: StoredSeason): Promise<boolean>;
  /** Replaces a division's fixtures, if it's still at `expectedVersion` and its season still has `status`. */
  saveFixtures(division: StoredDivision, expectedVersion: number, status: SeasonStatus): Promise<boolean>;
  /**
   * Stores a result and counts it on its season, if the one stored is still `expectedChangeId`'s (null for none) and the
   * season is live. Results of two matches can be saved at the same moment.
   */
  saveResult(result: StoredResult, expectedChangeId: string | null): Promise<boolean>;
  /** Deletes a result, on the same terms. */
  clearResult(result: StoredResult): Promise<boolean>;
  /** A season's, in no particular order. */
  findPlayOffs(leagueId: string, seasonId: string, consistent?: boolean): Promise<StoredPlayOff[]>;
  /** Stores a play-off, if the one stored is still `expectedChangeId`'s (null for none) and the season has finished. */
  savePlayOff(playOff: StoredPlayOff, expectedChangeId: string | null): Promise<boolean>;
  /** Deletes one, on the same terms. */
  deletePlayOff(playOff: StoredPlayOff): Promise<boolean>;
  /** Replaces a division and its league. False if either has changed. */
  replaceTeams(league: StoredLeague, expectedVersion: number, division: StoredDivision, expectedDivisionVersion: number): Promise<boolean>;
  /** The ID of the league an invitation is to, whether or not it can still be used. Always strongly consistent. */
  findIdByInvitation(codeHash: string): Promise<string | undefined>;
  /** Replaces a league that has a new invitation, storing what finds it. False if the league has changed, as those below. */
  addInvitation(league: StoredLeague, expectedVersion: number, invitation: Invitation): Promise<boolean>;
  removeInvitation(league: StoredLeague, expectedVersion: number, invitation: Invitation): Promise<boolean>;
  /** Replaces a league that has a new administrator, whose own list it's then in. */
  addAdministrator(league: StoredLeague, expectedVersion: number, administrator: Administrator): Promise<boolean>;
  /** Replaces a league that one no longer runs, which leaves their own list. */
  removeAdministrator(league: StoredLeague, expectedVersion: number, administrator: Administrator): Promise<boolean>;
  /** Changes who's named as having last changed a league's results and play-offs, wherever it's `name`. */
  replaceChangedBy(leagueId: string, name: string, replacement: string): Promise<void>;
  /** Deletes some of what a league holds besides itself. True if there may be more. */
  deleteSomeContents(leagueId: string): Promise<boolean>;
  /** Deletes a league that holds nothing else, freeing its addresses and cancelling its invitations. False if it has changed. */
  delete(league: StoredLeague): Promise<boolean>;
}

const CODE_REFUSED = "The code can't be used";
const IdSchema = z.uuid();
const ListSchema = z.enum(['active', 'finished', 'mine']);

/** What a season can become, from what it is (D11-D14). */
const NEXT_STATUSES: Record<SeasonStatus, SeasonStatus[]> = {
  draft: ['live'],
  live: ['draft', 'complete'],
  complete: ['live'],
};

export class LeagueService {
  constructor(
    private readonly repository: LeagueRepository,
    private readonly newId: () => string,
    private readonly clock: () => Date = () => new Date(),
    private readonly newCode: () => string = () => newSecret(CODE_BYTES),
  ) {}

  /** Whether a code can be used, which doesn't use it. A 404 whatever the reason it can't be (spec: creation-codes, D16). */
  async checkCode({ code }: CheckCodeRequest): Promise<void> {
    const codeHash = hashCode(code, 'league');
    const stored = codeHash === undefined ? undefined : await this.repository.findCode(codeHash);
    if (!isUsable(stored, this.clock().toISOString())) throw notFound('No such code can be used');
  }

  /** The code a request came with, to be used now. A 403 if it isn't one. */
  private codeUse(code: string): CodeUse {
    const codeHash = hashCode(code, 'league');
    if (codeHash === undefined) throw forbidden('Not a league code');
    return { codeHash, usedAt: this.clock().toISOString() };
  }

  /** A resend of the same create returns the league it made. A 409 otherwise means the address has just been taken. */
  async create(subject: string, creatorName: string, request: CreateLeagueRequest): Promise<LeagueView> {
    const { leagueId, name, description, address, isPublic, divisions, divisionNames, rules } = request;
    const code = this.codeUse(request.code);
    const league: StoredLeague = {
      leagueId,
      name,
      description,
      addresses: [address],
      isPublic,
      administrators: [{ adminId: this.newId(), subject, name: creatorName, isCreator: true }],
      invitations: [],
      setup: { divisions, rules, ...(divisionNames && { divisionNames }) },
      seasons: [],
      seasonsAllowed: 1,
      createdAt: code.usedAt,
      version: 1,
    };
    const outcome = await this.repository.create(league, code);
    if (outcome === 'created') {
      logger.info(`League ${leagueId} created`, { event: 'league_created', leagueId });
      return viewFor(league, subject)!;
    }
    if (outcome === 'codeRefused') throw forbidden(CODE_REFUSED);
    // Just written, perhaps by this request's first attempt: read it as it is now. If it's the address that's taken,
    // there's none to find.
    const stored = await this.repository.find(leagueId, true);
    if (stored === undefined || administratorFor(stored, subject)?.isCreator !== true) {
      throw conflict(`League ${leagueId} wasn't created: ${outcome}`);
    }
    return viewFor(stored, subject)!;
  }

  /** ?list=active, finished or mine (D2), by name. */
  async list(subject: string, list: string | undefined): Promise<LeagueSummary[]> {
    const parsed = ListSchema.safeParse(list);
    if (!parsed.success) throw badRequest(`Unknown list: ${list}`);
    if (parsed.data !== 'mine') return this.repository.list(parsed.data);
    const leagues = await this.repository.findByAdministrator(subject);
    // Stryker disable next-line EqualityOperator: no two are equal, as each ends in the league's ID.
    return leagues.toSorted((a, b) => (nameOrder(a) < nameOrder(b) ? -1 : 1)).map(toSummary);
  }

  /** Whether a new league could have an address. One that can't be an address isn't free. */
  async isAddressFree(address: string): Promise<boolean> {
    const parsed = AddressSchema.safeParse(address);
    return parsed.success && (await this.repository.findIdByAddress(parsed.data)) === undefined;
  }

  /** By ID or address: an address is too short to be mistaken for an ID. */
  async find(idOrAddress: string, subject: string): Promise<LeagueView> {
    const league = await this.lookUp(idOrAddress);
    const view = league && viewFor(league, subject);
    if (view === undefined) throw notFound(`No league ${idOrAddress}`);
    return view;
  }

  /**
   * A league for someone who isn't signed in (D38), read as it is now: making it private takes effect at once. One that's
   * private, not live yet or unknown is the same 404, so nobody can tell that a private one exists.
   */
  async findPublic(idOrAddress: string): Promise<PublicLeague> {
    const league = await this.lookUp(idOrAddress, true);
    if (league === undefined || !isOpenToAll(league)) throw notFound(`No public league ${idOrAddress}`);
    return PublicLeagueSchema.parse(viewFor(league, NOBODY));
  }

  private async lookUp(idOrAddress: string, consistent = false): Promise<StoredLeague | undefined> {
    if (IdSchema.safeParse(idOrAddress).success) return this.repository.find(idOrAddress, consistent);
    const address = AddressSchema.safeParse(idOrAddress);
    const leagueId = address.success ? await this.repository.findIdByAddress(address.data) : undefined;
    return leagueId === undefined ? undefined : this.repository.find(leagueId, consistent);
  }

  /** Its name, description, address and who can view. Its old address still works, and it can go back to it (D40). */
  async edit(leagueId: string, subject: string, request: EditLeagueRequest): Promise<LeagueView> {
    const league = await this.loadToChange(leagueId, subject, request.expectedVersion);
    const { name, description, address, isPublic } = request;
    const addresses = [address, ...league.addresses.filter((existing) => existing !== address)];
    if (addresses.length > MAX_OLD_ADDRESSES + 1) {
      throw badRequest(`League ${leagueId} has had ${MAX_OLD_ADDRESSES} other addresses already`);
    }
    const edited = changed(league, { name, description, addresses, isPublic });
    const newAddress = league.addresses.includes(address) ? undefined : address;
    const outcome = await this.repository.replace(edited, league.version, newAddress);
    if (outcome !== 'replaced') throw conflict(`League ${leagueId} wasn't changed: ${outcome}`);
    return viewFor(edited, subject)!;
  }

  /**
   * Deletes the league and everything in it (D37). The league itself goes last, so if this stops part way, deleting it
   * again carries on. False if there wasn't time for all of it: the caller asks again.
   */
  async delete(leagueId: string, subject: string): Promise<boolean> {
    const league = await this.loadAsCreator(leagueId, subject);
    const started = this.clock().getTime();
    while (await this.repository.deleteSomeContents(leagueId)) {
      if (this.clock().getTime() - started >= DELETE_BUDGET_MS) return false;
    }
    if (!(await this.repository.delete(league))) throw stale(`League ${leagueId}`);
    logger.info(`League ${leagueId} deleted`, { event: 'league_deleted', leagueId });
    return true;
  }

  /**
   * A draft season with no fixtures (D9). Its divisions and rules are what the next one will start from. It needs a code
   * if the league has no season left to create (spec: creation-codes, D21, D22).
   */
  async createSeason(leagueId: string, subject: string, request: CreateSeasonRequest): Promise<LeagueView> {
    const { seasonId, name, startDate, divisions, divisionNames, rules, expectedVersion } = request;
    const league = await this.loadAsAdministrator(leagueId, subject);
    // A resend of the create that made it.
    if (league.seasons.some((season) => season.seasonId === seasonId)) return viewFor(league, subject)!;
    requireVersion(league, expectedVersion);
    this.requireStartInRange(startDate);
    requireNoOther(league, 'draft');
    requireNameFree(league.seasons, name);
    if (league.seasons.length >= MAX_SEASONS) throw badRequest(`A league can have ${MAX_SEASONS} seasons`);
    const code = league.seasonsAllowed > 0 ? undefined : this.codeUse(request.code ?? '');

    const season: StoredSeason = {
      leagueId,
      seasonId,
      name,
      startDate,
      status: 'draft',
      fixtureCounts: divisions.map(() => 0),
      resultCount: 0,
      version: 1,
    };
    const stored = divisions.map(
      (teams, index): StoredDivision => ({
        leagueId,
        seasonId,
        division: index + 1,
        rules: rules[index]!,
        teams: teams.map((team, place) => ({ teamId: `t${place + 1}`, name: team })),
        fixtures: [],
        freeWeeks: [],
        version: 1,
      }),
    );
    const listed: LeagueSeason = {
      seasonId,
      name,
      startDate,
      status: 'draft',
      divisionCount: divisions.length,
      teamCount: divisions.flat().length,
      ...(divisionNames && { divisionNames }),
    };
    const updated = changed(league, {
      setup: { divisions, rules, ...(divisionNames && { divisionNames }) },
      seasons: [...league.seasons, listed],
      seasonsAllowed: code === undefined ? league.seasonsAllowed - 1 : 0,
    });
    const outcome = await this.repository.createSeason(updated, league.version, season, stored, code);
    if (outcome === 'stale') throw stale(`League ${leagueId}`);
    if (outcome === 'codeRefused') throw forbidden(CODE_REFUSED);
    return viewFor(updated, subject)!;
  }

  /** Its name and its divisions' (D52), at any time, and its start date while it's a draft. */
  async editSeason(leagueId: string, seasonId: string, subject: string, request: EditSeasonRequest): Promise<LeagueView> {
    const { league, season } = await this.loadSeasonToChange(leagueId, seasonId, subject, request.expectedVersion);
    const { name, startDate, divisionNames } = request;
    if (startDate !== season.startDate) {
      if (season.status !== 'draft') throw conflict(`Season ${seasonId} has started`);
      this.requireStartInRange(startDate);
    }
    requireNameFree(league.seasons.filter((other) => other.seasonId !== seasonId), name);
    if (divisionNames === undefined) return this.saveSeason(league, season, { name, startDate }, subject);
    if (divisionNames.length !== season.fixtureCounts.length) throw badRequest(`Season ${seasonId} has ${season.fixtureCounts.length} divisions`);
    return this.saveSeason(nameDivisions(league, seasonId, divisionNames), season, { name, startDate }, subject);
  }

  /** Goes live, back to draft, finishes or reopens (D11-D14). */
  async setStatus(leagueId: string, seasonId: string, subject: string, request: SeasonStatusRequest): Promise<LeagueView> {
    const { league, season } = await this.loadSeasonToChange(leagueId, seasonId, subject, request.expectedVersion);
    const { status } = request;
    if (!NEXT_STATUSES[season.status].includes(status)) {
      throw conflict(`Season ${seasonId} can't go from ${season.status} to ${status}`);
    }
    if (status !== 'complete') requireNoOther(league, status);
    // Only a draft can have one.
    if (season.fixtureCounts.includes(0)) {
      throw conflict(`Season ${seasonId} has a division with no fixtures`);
    }
    if (status === 'draft' && season.resultCount > 0) throw conflict(`Season ${seasonId} has results`);
    const view = await this.saveSeason(league, season, { status }, subject);
    logger.info(`Season ${seasonId} is ${status}`, { event: `season_${status}`, leagueId, seasonId });
    return view;
  }

  /** Deletes a draft (D37). Another can be created in its place without a code (spec: creation-codes, D22). */
  async deleteSeason(leagueId: string, seasonId: string, subject: string): Promise<LeagueView> {
    const { league, season } = await this.loadSeason(await this.loadAsAdministrator(leagueId, subject), seasonId);
    if (season.status !== 'draft') throw conflict(`Season ${seasonId} has started`);
    const updated = changed(league, {
      seasons: league.seasons.filter((other) => other.seasonId !== seasonId),
      seasonsAllowed: league.seasonsAllowed + 1,
    });
    if (!(await this.repository.deleteSeason(updated, league.version, season))) throw stale(`Season ${seasonId}`);
    return viewFor(updated, subject)!;
  }

  /** One division of a season the caller can see. */
  async findDivision(leagueId: string, seasonId: string, division: string, subject: string): Promise<DivisionView> {
    return this.readDivision(await this.repository.find(leagueId), leagueId, seasonId, division, subject);
  }

  /** One division for someone who isn't signed in, on findPublic's terms. */
  async findPublicDivision(leagueId: string, seasonId: string, division: string): Promise<PublicDivision> {
    const league = await this.repository.find(leagueId, true);
    if (league === undefined || !isOpenToAll(league)) throw notFound(`No public league ${leagueId}`);
    return PublicDivisionSchema.parse(await this.readDivision(league, leagueId, seasonId, division, NOBODY));
  }

  private async readDivision(
    league: StoredLeague | undefined,
    leagueId: string,
    seasonId: string,
    division: string,
    subject: string | undefined,
  ): Promise<DivisionView> {
    const isVisible = league && viewFor(league, subject)?.seasons.some((season) => season.seasonId === seasonId);
    if (!isVisible) throw notFound(`No season ${seasonId} in league ${leagueId}`);
    const [season, played, playOffs] = await Promise.all([
      this.repository.findSeason(leagueId, seasonId),
      this.repository.findPlayedDivision(leagueId, seasonId, Number(division)),
      this.repository.findPlayOffs(leagueId, seasonId),
    ]);
    if (season === undefined || played === undefined) throw notFound(`No division ${division} in season ${seasonId}`);
    return this.viewDivision(season, played, playOffs, administratorFor(league, subject) !== undefined);
  }

  /** With the names of its play-offs' teams, which can be another division's. */
  private async viewDivision(
    season: StoredSeason,
    played: PlayedDivision,
    playOffs: StoredPlayOff[],
    isAdministrator = true,
  ): Promise<DivisionView> {
    const sides = await this.findSides(played.division, involving(playOffs, played.division.division));
    return toDivisionView(season, played, isAdministrator, playOffs, sides);
  }

  /** The teams of a division, and of any others the play-offs are between. */
  private async findSides(division: StoredDivision, playOffs: { homeId: string; awayId: string }[]) {
    const numbers = new Set(playOffs.flatMap(({ homeId, awayId }) => [splitSide(homeId).division, splitSide(awayId).division]));
    numbers.delete(division.division);
    const others = await Promise.all([...numbers].map((number) => this.repository.findDivision(division.leagueId, division.seasonId, number)));
    return sidesIn([division, ...others.filter((other) => other !== undefined)]);
  }

  /** All of a division's fixtures while its season is a draft, and only their dates once it's live (D12). Its free weeks in either (D47). */
  async saveFixtures(
    leagueId: string,
    seasonId: string,
    division: string,
    subject: string,
    request: SaveFixturesRequest,
  ): Promise<DivisionView> {
    const loaded = await this.loadDivisionToChange(leagueId, seasonId, division, subject, request.expectedVersion);
    const { season, stored, results, playOffs } = loaded;
    const { fixtures, freeWeeks = stored.freeWeeks } = request;
    const teamIds = stored.teams.map((team) => team.teamId);
    const error = fixtureError(fixtures, teamIds) ?? freeWeekError(freeWeeks, teamIds);
    if (error !== undefined) throw badRequest(error);
    if (season.status === 'live' && !onlyDatesDiffer(stored.fixtures, fixtures)) {
      throw conflict(`Season ${seasonId} is live: only its fixtures' dates and venues can change`);
    }
    const played = playedPostponement(stored.fixtures, fixtures, results.map((result) => result.fixtureId));
    if (played !== undefined) throw conflict(`Fixture ${played} has been played, so it can't be postponed`);
    const saved = { ...stored, fixtures: byDate(fixtures), freeWeeks: byDate(freeWeeks), version: stored.version + 1 };
    if (!(await this.repository.saveFixtures(saved, stored.version, season.status))) throw stale(`Division ${division}`);
    return this.viewDivision(season, { division: saved, results }, playOffs);
  }

  /** Enters, edits or clears a match's result while the season is live (D23). */
  async saveResult(
    leagueId: string,
    seasonId: string,
    division: string,
    fixtureId: string,
    subject: string,
    request: SaveResultRequest,
  ): Promise<DivisionView> {
    const { league, season, stored, results, playOffs } = await this.loadUnfinishedDivision(leagueId, seasonId, division, subject);
    if (season.status !== 'live') throw conflict(`Season ${seasonId} isn't live`);
    const fixture = stored.fixtures.find((other) => other.fixtureId === fixtureId);
    if (fixture === undefined) throw notFound(`No fixture ${fixtureId} in division ${division}`);
    const { result, expectedChangeId } = request;
    const existing = results.find((other) => other.fixtureId === fixtureId);
    if (isVoid(fixture, stored.teams, existing !== undefined)) throw conflict(`Fixture ${fixtureId} is void: one of its teams was removed`);
    if ((existing?.changeId ?? null) !== expectedChangeId) throw stale(`Result ${fixtureId}`);
    const others = results.filter((other) => other !== existing);

    if (result === null) {
      // There is one: the request can't expect none.
      if (!(await this.repository.clearResult(existing!))) throw stale(`Result ${fixtureId}`);
      return this.viewDivision(season, { division: stored, results: others }, playOffs);
    }
    if (fixture.isPostponed) throw conflict(`Fixture ${fixtureId} is postponed: it needs a new date first`);
    const error = resultError(result, fixture, stored.rules.bestOf);
    if (error !== undefined) throw badRequest(error);
    const saved: StoredResult = {
      ...result,
      leagueId,
      seasonId,
      division: stored.division,
      fixtureId,
      changeId: this.newId(),
      changedBy: administratorFor(league, subject)!.name,
      changedAt: this.clock().toISOString(),
    };
    if (!(await this.repository.saveResult(saved, expectedChangeId))) throw stale(`Result ${fixtureId}`);
    return this.viewDivision(season, { division: stored, results: [...others, saved] }, playOffs);
  }

  /**
   * Makes or changes a play-off, with or without its result, once the season has finished (D48). Its teams can be any two
   * of the season's: `division` is only the one to return.
   */
  async savePlayOff(
    leagueId: string,
    seasonId: string,
    division: string,
    playOffId: string,
    subject: string,
    request: SavePlayOffRequest,
  ): Promise<DivisionView> {
    const loaded = await this.loadPlayOff(leagueId, seasonId, division, playOffId, subject);
    const { league, season, stored, results, existing, others } = loaded;
    const { expectedChangeId, ...playOff } = request;
    if ((existing?.changeId ?? null) !== expectedChangeId) throw stale(`Play-off ${playOffId}`);
    // One that's being changed is there already.
    if (others.length >= MAX_PLAY_OFFS) throw badRequest(`A season can have ${MAX_PLAY_OFFS} play-offs`);
    const { homeId, awayId, result, bestOf } = playOff;
    if (homeId === awayId) throw badRequest('A team against itself');
    const sides = await this.findSides(stored, [...involving(others, stored.division), playOff]);
    if (!sides.has(homeId) || !sides.has(awayId)) throw badRequest(`A team that isn't in season ${seasonId}`);
    const error = result === null ? undefined : resultError(result, playOff, bestOf);
    if (error !== undefined) throw badRequest(error);
    const saved: StoredPlayOff = {
      ...playOff,
      leagueId,
      seasonId,
      playOffId,
      changeId: this.newId(),
      changedBy: administratorFor(league, subject)!.name,
      changedAt: this.clock().toISOString(),
    };
    if (!(await this.repository.savePlayOff(saved, expectedChangeId))) throw stale(`Play-off ${playOffId}`);
    return toDivisionView(season, { division: stored, results }, true, [...others, saved], sides);
  }

  /** Deletes a play-off, and its result if it has one. Returns `division` without it. */
  async deletePlayOff(leagueId: string, seasonId: string, division: string, playOffId: string, subject: string): Promise<DivisionView> {
    const loaded = await this.loadPlayOff(leagueId, seasonId, division, playOffId, subject);
    const { season, stored, results, existing, others } = loaded;
    if (existing === undefined) throw notFound(`No play-off ${playOffId} in season ${seasonId}`);
    if (!(await this.repository.deletePlayOff(existing))) throw stale(`Play-off ${playOffId}`);
    return this.viewDivision(season, { division: stored, results }, others);
  }

  /** A finished season's division, with the play-off to change apart from the others: undefined for a new one. */
  private async loadPlayOff(leagueId: string, seasonId: string, division: string, playOffId: string, subject: string) {
    const loaded = await this.loadDivision(leagueId, seasonId, division, subject);
    if (loaded.season.status !== 'complete') throw conflict(`Season ${seasonId} hasn't finished`);
    const existing = loaded.playOffs.find((other) => other.playOffId === playOffId);
    return { ...loaded, existing, others: loaded.playOffs.filter((other) => other !== existing) };
  }

  /**
   * Renames a team in a season that hasn't finished. Also in what the next season starts from, so that a corrected name
   * stays corrected. Saving the league too means two renames at once can't give two divisions the same name.
   */
  async renameTeam(
    leagueId: string,
    seasonId: string,
    division: string,
    teamId: string,
    subject: string,
    request: RenameTeamRequest,
  ): Promise<DivisionView> {
    const loaded = await this.loadDivisionToChange(leagueId, seasonId, division, subject, request.expectedVersion);
    const { league, season, stored, results, playOffs } = loaded;
    const { name } = request;
    const team = stored.teams.find((other) => other.teamId === teamId);
    if (team === undefined) throw notFound(`No team ${teamId} in division ${division}`);

    const divisions = await Promise.all(
      season.fixtureCounts.map((_, index) => this.repository.findDivision(leagueId, seasonId, index + 1, true)),
    );
    const others = divisions.flatMap((other) =>
      other!.teams.filter((entry) => other!.division !== stored.division || entry.teamId !== teamId),
    );
    requireNameFree(others, name);

    const renamed = {
      ...stored,
      teams: stored.teams.map((other) => (other === team ? { ...team, name } : other)),
      version: stored.version + 1,
    };
    const updated = changed(league, { setup: renameInSetup(league.setup, team.name, name) });
    if (!(await this.repository.replaceTeams(updated, league.version, renamed, stored.version))) {
      throw stale(`Division ${division}`);
    }
    return this.viewDivision(season, { division: renamed, results }, playOffs);
  }

  /** Makes an invitation to run the league (D42). The code is returned this once, and only its hash is stored. */
  async invite(leagueId: string, subject: string): Promise<{ code: string; league: LeagueView }> {
    return this.untilSaved(`League ${leagueId}`, async () => {
      const league = await this.loadAsCreator(leagueId, subject);
      const now = this.clock();
      const unused = league.invitations.filter((invitation) => !isExpired(invitation, now));
      if (unused.length >= MAX_INVITATIONS) throw badRequest(`League ${leagueId} has ${MAX_INVITATIONS} unused invitations`);
      // Counting the unused ones means that accepting one never has to be refused for there being too many.
      if (league.administrators.length + unused.length >= MAX_ADMINISTRATORS) {
        throw badRequest(`League ${leagueId} can have ${MAX_ADMINISTRATORS} administrators`);
      }
      const code = this.newCode();
      const invitation: Invitation = {
        invitationId: this.newId(),
        codeHash: hashSecret(code),
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + INVITATION_MS).toISOString(),
      };
      const updated = changed(league, { invitations: [...unused, invitation] });
      if (!(await this.repository.addInvitation(updated, league.version, invitation))) return undefined;
      return { code, league: viewFor(updated, subject)! };
    });
  }

  /** Cancels an unused invitation. */
  async cancelInvitation(leagueId: string, invitationId: string, subject: string): Promise<LeagueView> {
    return this.untilSaved(`League ${leagueId}`, async () => {
      const league = await this.loadAsCreator(leagueId, subject);
      const invitation = league.invitations.find((other) => other.invitationId === invitationId);
      if (invitation === undefined) throw notFound(`No invitation ${invitationId} to league ${leagueId}`);
      const updated = changed(league, { invitations: league.invitations.filter((other) => other !== invitation) });
      const isSaved = await this.repository.removeInvitation(updated, league.version, invitation);
      return isSaved ? viewFor(updated, subject)! : undefined;
    });
  }

  /** The league a code is an invitation to, without using it (D43). */
  async checkInvitation(code: string, subject: string): Promise<InvitationView> {
    const { league, isAdministrator } = await this.loadInvited(code, subject);
    return { name: league.name, address: league.addresses[0]!, isAdministrator };
  }

  /**
   * Makes the caller an administrator, using the invitation up. Saving the league from the version that still had it means
   * only one person can. Someone who already runs the league, as after a resend of this, gets it with nothing changed.
   */
  async acceptInvitation(code: string, subject: string, name: string): Promise<LeagueView> {
    return this.untilSaved('An invitation', async () => {
      const { league, invitation, isAdministrator } = await this.loadInvited(code, subject);
      if (isAdministrator) return viewFor(league, subject)!;
      const administrator: Administrator = { adminId: this.newId(), subject, name, isCreator: false };
      const updated = changed(league, {
        administrators: [...league.administrators, administrator],
        invitations: league.invitations.filter((other) => other !== invitation),
      });
      if (!(await this.repository.addAdministrator(updated, league.version, administrator))) return undefined;
      const { leagueId } = league;
      logger.info(`League ${leagueId} has a new administrator`, { event: 'league_administrator_added', leagueId });
      return viewFor(updated, subject)!;
    });
  }

  /**
   * The creator removes another administrator, or one leaves (D44). Returns the league as the caller now sees it: null
   * for someone who has left one that has never gone live.
   */
  async removeAdministrator(leagueId: string, adminId: string, subject: string): Promise<LeagueView | null> {
    return this.untilSaved(`League ${leagueId}`, async () => {
      const league = await this.loadAsAdministrator(leagueId, subject);
      const administrator = league.administrators.find((other) => other.adminId === adminId);
      if (administrator === undefined) throw notFound(`No administrator ${adminId} of league ${leagueId}`);
      if (administrator.isCreator) throw forbidden("A league's creator can't leave it");
      if (administrator.subject !== subject) requireCreator(league, subject);
      const updated = changed(league, { administrators: league.administrators.filter((other) => other !== administrator) });
      const isSaved = await this.repository.removeAdministrator(updated, league.version, administrator);
      return isSaved ? (viewFor(updated, subject) ?? null) : undefined;
    });
  }

  /**
   * Takes someone's name and account off the leagues they run, as they're deleting their account: the leagues stay, for
   * everyone else. False if there's more than fits in one request: the same request again carries on.
   */
  async forgetAdministrator(subject: string): Promise<boolean> {
    const started = this.clock().getTime();
    for (const { leagueId } of await this.repository.findByAdministrator(subject)) {
      if (this.clock().getTime() - started >= DELETE_BUDGET_MS) return false;
      await this.untilSaved(`League ${leagueId}`, async () => (await this.forgetIn(leagueId, subject)) || undefined);
    }
    return true;
  }

  /** False if someone else's change got in first. */
  private async forgetIn(leagueId: string, subject: string): Promise<boolean> {
    const league = await this.repository.find(leagueId, true);
    const administrator = league && administratorFor(league, subject);
    // Deleted, or already done: the index can be a moment behind.
    if (administrator === undefined) return true;
    // Results have only a name, so another administrator's of the same name are changed too. First, as once the league is
    // changed it's no longer found.
    await this.repository.replaceChangedBy(leagueId, administrator.name, DELETED_PLAYER.name);
    const administrators = league!.administrators.map((other) => (other === administrator ? { ...other, ...DELETED_PLAYER } : other));
    return this.repository.removeAdministrator(changed(league!, { administrators }), league!.version, administrator);
  }

  /**
   * An invitation's league, if the caller runs it already or the invitation can be used. A code that's used, cancelled,
   * expired or made up is the same 404. The code is never in an error, as those are logged.
   */
  private async loadInvited(code: string, subject: string) {
    const codeHash = CODE.test(code) ? hashSecret(code) : undefined;
    const leagueId = codeHash && (await this.repository.findIdByInvitation(codeHash));
    const league = leagueId && (await this.repository.find(leagueId, true));
    if (!league) throw notFound('No such invitation');
    const isAdministrator = administratorFor(league, subject) !== undefined;
    const invitation = league.invitations.find((other) => other.codeHash === codeHash);
    if (!isAdministrator && (invitation === undefined || isExpired(invitation, this.clock()))) {
      throw notFound(`An invitation to league ${leagueId} has been used, cancelled or has expired`);
    }
    return { league, invitation, isAdministrator };
  }

  /** Makes a change that isn't based on anything the caller saw, again if someone else's got in first (undefined). */
  private async untilSaved<T>(what: string, attempt: () => Promise<T | undefined>): Promise<T> {
    for (let i = 0; i < SAVE_ATTEMPTS; i++) {
      const saved = await attempt();
      if (saved !== undefined) return saved;
    }
    throw stale(what);
  }

  private async saveSeason(
    league: StoredLeague,
    season: StoredSeason,
    change: Partial<Pick<StoredSeason, 'name' | 'startDate' | 'status'>>,
    subject: string,
  ): Promise<LeagueView> {
    const seasons = league.seasons.map((other) => (other.seasonId === season.seasonId ? { ...other, ...change } : other));
    const updated = changed(league, { seasons });
    const saved = { ...season, ...change, version: season.version + 1 };
    if (!(await this.repository.replaceSeason(updated, league.version, saved, season.version))) {
      throw stale(`Season ${season.seasonId}`);
    }
    return viewFor(updated, subject)!;
  }

  /** The league as it is now, for one of its administrators: a 403 for anyone else who can see it, or else a 404. */
  private async loadAsAdministrator(leagueId: string, subject: string): Promise<StoredLeague> {
    const league = await this.repository.find(leagueId, true);
    if (league === undefined || viewFor(league, subject) === undefined) throw notFound(`No league ${leagueId}`);
    if (administratorFor(league, subject) === undefined) throw forbidden(`Not an administrator of league ${leagueId}`);
    return league;
  }

  private async loadAsCreator(leagueId: string, subject: string): Promise<StoredLeague> {
    const league = await this.loadAsAdministrator(leagueId, subject);
    requireCreator(league, subject);
    return league;
  }

  private async loadToChange(leagueId: string, subject: string, expectedVersion: number): Promise<StoredLeague> {
    const league = await this.loadAsAdministrator(leagueId, subject);
    requireVersion(league, expectedVersion);
    return league;
  }

  private async loadSeason(league: StoredLeague, seasonId: string) {
    const season = await this.repository.findSeason(league.leagueId, seasonId, true);
    if (season === undefined) throw notFound(`No season ${seasonId} in league ${league.leagueId}`);
    return { league, season };
  }

  private async loadSeasonToChange(leagueId: string, seasonId: string, subject: string, expectedVersion: number) {
    return this.loadSeason(await this.loadToChange(leagueId, subject, expectedVersion), seasonId);
  }

  /** Removes a team part way through a season, or puts it back (D50). Its results are only marked, so nothing's lost. */
  async removeTeam(
    leagueId: string,
    seasonId: string,
    division: string,
    teamId: string,
    subject: string,
    { removal, expectedVersion }: RemoveTeamRequest,
  ): Promise<DivisionView> {
    const loaded = await this.loadDivisionToChange(leagueId, seasonId, division, subject, expectedVersion);
    const { season, stored, results, playOffs } = loaded;
    if (season.status !== 'live') throw conflict(`Season ${seasonId} isn't live`);
    const team = stored.teams.find((other) => other.teamId === teamId);
    if (team === undefined) throw notFound(`No team ${teamId} in division ${division}`);
    const changed = { teamId, name: team.name, ...(removal !== null && { removal }) };
    const saved = { ...stored, teams: stored.teams.map((other) => (other === team ? changed : other)), version: stored.version + 1 };
    // As a change to its fixtures is saved: only while the season is still live.
    if (!(await this.repository.saveFixtures(saved, stored.version, season.status))) throw stale(`Division ${division}`);
    return this.viewDivision(season, { division: saved, results }, playOffs);
  }

  private async loadDivisionToChange(
    leagueId: string,
    seasonId: string,
    division: string,
    subject: string,
    expectedVersion: number,
  ) {
    const loaded = await this.loadUnfinishedDivision(leagueId, seasonId, division, subject);
    if (loaded.stored.version !== expectedVersion) throw stale(`Division ${division}`);
    return loaded;
  }

  private async loadUnfinishedDivision(leagueId: string, seasonId: string, division: string, subject: string) {
    const loaded = await this.loadDivision(leagueId, seasonId, division, subject);
    if (loaded.season.status === 'complete') throw conflict(`Season ${seasonId} has finished`);
    return loaded;
  }

  /** A division as it is now, with its results and the season's play-offs, for an administrator to change. */
  private async loadDivision(leagueId: string, seasonId: string, division: string, subject: string) {
    const { league, season } = await this.loadSeason(await this.loadAsAdministrator(leagueId, subject), seasonId);
    const [played, playOffs] = await Promise.all([
      this.repository.findPlayedDivision(leagueId, seasonId, Number(division), true),
      this.repository.findPlayOffs(leagueId, seasonId, true),
    ]);
    if (played === undefined) throw notFound(`No division ${division} in season ${seasonId}`);
    return { league, season, stored: played.division, results: played.results, playOffs };
  }

  private requireStartInRange(startDate: string): void {
    if (Math.abs(Date.parse(startDate) - this.clock().getTime()) > START_RANGE_MS) {
      throw badRequest(`A season can't start on ${startDate}`);
    }
  }
}

/** The subject of someone who isn't signed in: no administrator's. */
const NOBODY = undefined;

/** Whether anyone with the link can see a league (D34): one that has never gone live is still its administrators' alone. */
const isOpenToAll = (league: StoredLeague) => league.isPublic && listingOf(league) !== undefined;

function changed(league: StoredLeague, change: Partial<StoredLeague>): StoredLeague {
  return { ...league, ...change, version: league.version + 1 };
}

const stale = (what: string) => conflict(`${what} has changed`);

/** For an administrator of the league. */
function requireCreator(league: StoredLeague, subject: string): void {
  if (!administratorFor(league, subject)!.isCreator) throw forbidden(`Only the creator of league ${league.leagueId} can do that`);
}

const isExpired = (invitation: Invitation, now: Date) => Date.parse(invitation.expiresAt) <= now.getTime();

function requireVersion(league: StoredLeague, expectedVersion: number): void {
  if (league.version !== expectedVersion) throw stale(`League ${league.leagueId}`);
}

/** A league has at most one draft season and one live one (D11). */
function requireNoOther(league: StoredLeague, status: SeasonStatus): void {
  if (league.seasons.some((season) => season.status === status)) {
    throw conflict(`League ${league.leagueId} already has a ${status} season`);
  }
}

function requireNameFree(others: { name: string }[], name: string): void {
  if (others.some((other) => sameName(other.name, name))) throw badRequest(`There's already one called ${name}`);
}

/** The next season starts from the new names too, if these are the latest season's divisions. */
function nameDivisions(league: StoredLeague, seasonId: string, divisionNames: string[]): StoredLeague {
  const isLatest = league.seasons.at(-1)!.seasonId === seasonId && league.setup.divisions.length === divisionNames.length;
  return {
    ...league,
    seasons: league.seasons.map((season) => (season.seasonId === seasonId ? { ...season, divisionNames } : season)),
    setup: isLatest ? { ...league.setup, divisionNames } : league.setup,
  };
}

/** The old name replaced wherever it is, unless the new one is there already. */
function renameInSetup(setup: StoredLeague['setup'], from: string, to: string): StoredLeague['setup'] {
  const taken = setup.divisions.flat().some((team) => sameName(team, to) && !sameName(team, from));
  if (taken) return setup;
  return { ...setup, divisions: setup.divisions.map((teams) => teams.map((team) => (sameName(team, from) ? to : team))) };
}
