import { decidersOf, involving, sideId, splitSide } from "../../../league-service/src/play-off-rules";
import { isVoid, ranked, type Removal } from "../../../league-service/src/removal-rules";
import { standings } from "../../../shared/src/standings";
import { divisionStats } from "../../../league-service/src/stats";
import type { Administrator, Invitation } from "@/lib/administrators";
import type { Fixture, FreeWeek, League, LeagueSummary, MatchResult, PlayedDivision, Rules, SeasonStatus } from "@/lib/league";
import type { CreateLeagueRequest, CreateSeasonRequest, EditLeagueRequest, SavePlayOffRequest } from "@/lib/league-requests";
import { addressProblem } from "@/lib/league-setup";

/*
 * Leagues for the fake match-engine (fake-match-engine.ts): a small model of league-service's, enough to answer the UI's
 * requests as it does, with its own stats and shared's table (the stats need npm ci in league-service, for its link to
 * shared). The contract test (src/lib/league.contract.test.ts) checks the real responses.
 */

interface FakeResult extends MatchResult {
  changeId: string;
  changedBy: string;
  changedAt: string;
}

interface FakePlayOff extends Omit<SavePlayOffRequest, "expectedChangeId"> {
  playOffId: string;
  changeId: string;
  changedBy: string;
  changedAt: string;
}

export interface FakeSeason {
  seasonId: string;
  name: string;
  startDate: string;
  status: SeasonStatus;
  /** Each division's, Division 1 first. A team's ID is its place: t1, t2... Results are by fixture ID. */
  divisions: { teams: string[]; removed?: Record<string, Removal>; fixtures: Fixture[]; freeWeeks?: FreeWeek[]; version: number; results?: Record<string, FakeResult> }[];
  playOffs?: FakePlayOff[];
  divisionNames?: string[] | undefined;
}

export interface FakeLeague {
  leagueId: string;
  creatorSubject: string;
  /** Those the creator has invited. */
  others?: { adminId: string; subject: string; name: string }[];
  invitations?: (Invitation & { code: string })[];
  name: string;
  description: string;
  address: string;
  oldAddresses?: string[];
  isPublic: boolean;
  setup: { divisions: string[][]; divisionNames?: string[] | undefined; rules: Rules[] };
  seasons: FakeSeason[];
  /** How many can be created without another code. */
  seasonsAllowed: number;
  version: number;
}

export const LEAGUE_ID = "00000000-0000-4000-8000-0000000000c1";
export const SEASON_ID = "00000000-0000-4000-8000-0000000000d1";
/** An invitation's: 43 characters, as they all are. */
export const INVITATION_CODE = "a".repeat(43);

/** A stored result. The stats are none unless given. */
export function fakeResult(home: number, away: number, stats: Partial<FakeResult> = {}): FakeResult {
  return {
    score: { home, away },
    oneEighties: [],
    checkouts: [],
    bestLegs: [],
    changeId: `change-${home}-${away}`,
    changedBy: "Alice",
    changedAt: "2026-10-06T09:00:00.000Z",
    ...stats,
  };
}

/** A stored play-off, still to be played. Its teams are with their divisions: "1/t1". */
export function fakePlayOff(homeId: string, awayId: string, change: Partial<FakePlayOff> = {}): FakePlayOff {
  const { changeId, changedBy, changedAt } = fakeResult(0, 0);
  return { playOffId: "playoff1", title: "Play-off", date: "2026-11-02", bestOf: 13, homeId, awayId, result: null, changeId, changedBy, changedAt, ...change };
}

/** Alice's league of two divisions, with no season yet: once it has one, the next needs a code. */
export function fakeLeague(change: Partial<FakeLeague> = {}): FakeLeague {
  return {
    leagueId: LEAGUE_ID,
    creatorSubject: "sub-alice",
    name: "Eastwick Darts",
    description: "",
    address: "eastwick",
    isPublic: true,
    setup: {
      divisions: [
        ["Anchor", "Bell", "Crown", "Dolphin"],
        ["Eagle", "Fox"],
      ],
      rules: [
        { bestOf: 12, win: 3, draw: 1 },
        { bestOf: 12, win: 3, draw: 1 },
      ],
    },
    seasons: [],
    seasonsAllowed: change.seasons === undefined ? 1 : 0,
    version: 1,
    ...change,
  };
}

/** A draft of that league, starting on Mon 5 Oct 2026. `fixtures` are Division 1's: [date, home, away]. */
export function draftSeason(fixtures: [string, string, string][] = [], change: Partial<FakeSeason> = {}): FakeSeason {
  const [first, second] = fakeLeague().setup.divisions;
  return {
    seasonId: SEASON_ID,
    name: "Winter",
    startDate: "2026-10-05",
    status: "draft",
    divisions: [
      {
        teams: first!,
        fixtures: fixtures.map(([date, home, away], index) => ({
          fixtureId: `fixture${index + 1}`,
          date,
          homeId: `t${first!.indexOf(home) + 1}`,
          awayId: `t${first!.indexOf(away) + 1}`,
        })),
        version: 1,
      },
      { teams: second!, fixtures: [{ fixtureId: "fixture1", date: "2026-10-05", homeId: "t1", awayId: "t2" }], version: 1 },
    ],
    ...change,
  };
}

const administratorsOf = (league: FakeLeague, caller?: string): (Administrator & { subject: string })[] =>
  [{ adminId: "creator", subject: league.creatorSubject, name: "Alice" }, ...(league.others ?? [])].map((administrator, index) => ({
    ...administrator,
    isCreator: index === 0,
    isYou: administrator.subject === caller,
  }));

const hasStarted = (league: FakeLeague) => league.seasons.some((season) => season.status !== "draft");

function currentSeason({ seasons }: FakeLeague): FakeSeason | undefined {
  const latest = seasons.filter((season) => season.status === "complete").sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  return seasons.find((season) => season.status === "live") ?? latest ?? seasons[0];
}

/** What GET /public/leagues/{id} has of it, and what's in every other view too. */
function publicView(league: FakeLeague, isAdministrator: boolean) {
  const { leagueId, name, address, description } = league;
  return {
    leagueId,
    name,
    address,
    description,
    seasons: league.seasons
      .filter((season) => isAdministrator || season.status !== "draft")
      .map(({ divisions, ...season }) => ({ ...season, divisionCount: divisions.length })),
    currentSeasonId: currentSeason(league)?.seasonId ?? null,
  };
}

function leagueView(league: FakeLeague, caller: string): League {
  const { setup, version, seasonsAllowed, isPublic, oldAddresses = [], invitations = [] } = league;
  const administrators = administratorsOf(league, caller);
  const you = administrators.find((administrator) => administrator.isYou);
  return {
    ...publicView(league, you !== undefined),
    isPublic,
    role: you === undefined ? "viewer" : you.isCreator ? "creator" : "administrator",
    manage:
      you === undefined
        ? null
        : {
            version,
            setup,
            seasonsAllowed,
            oldAddresses,
            administrators: administrators.map(({ adminId, name, isCreator, isYou }) => ({ adminId, name, isCreator, isYou })),
            invitations: you.isCreator
              ? invitations.map(({ invitationId, createdAt, expiresAt }) => ({ invitationId, createdAt, expiresAt }))
              : null,
          },
  };
}

function summary(league: FakeLeague): LeagueSummary {
  const season = currentSeason(league);
  const divisions = season?.divisions.map(({ teams }) => teams) ?? league.setup.divisions;
  return {
    leagueId: league.leagueId,
    address: league.address,
    name: league.name,
    season: season === undefined ? null : { name: season.name, status: season.status },
    divisionCount: divisions.length,
    teamCount: divisions.flat().length,
  };
}

function divisionView(league: FakeLeague, season: FakeSeason, division: number, isAdministrator: boolean): PlayedDivision {
  const { seasonId, name, startDate, status } = season;
  const { version, results = {}, removed = {}, ...stored } = season.divisions[division - 1]!;
  const teams = stored.teams.map((team, index) => ({ teamId: `t${index + 1}`, name: team, removal: removed[`t${index + 1}`] }));
  const fixtures = stored.fixtures.toSorted((a, b) => a.date.localeCompare(b.date));
  const played = fixtures.flatMap(({ fixtureId, homeId, awayId }) => {
    const result = results[fixtureId];
    return result === undefined || isVoid({ homeId, awayId }, teams, true) ? [] : [{ fixtureId, homeId, awayId, ...result }];
  });
  // A division a test has added has the first's.
  const rules = league.setup.rules[division - 1] ?? league.setup.rules[0]!;
  const playOffs = involving(season.playOffs ?? [], division);
  const sideOf = (id: string) => {
    const side = splitSide(id);
    return { teamId: id, division: side.division, name: season.divisions[side.division - 1]!.teams.find((_, index) => sideId(side.division, `t${index + 1}`) === id)! };
  };
  return {
    season: { seasonId, name, startDate, status },
    division,
    rules,
    teams,
    fixtures,
    freeWeeks: (stored.freeWeeks ?? []).toSorted((a, b) => a.date.localeCompare(b.date)),
    results: played.map(({ fixtureId, score, oneEighties, checkouts, bestLegs, changeId, changedBy, changedAt }) => ({
      fixtureId,
      score,
      oneEighties,
      checkouts,
      bestLegs,
      manage: isAdministrator ? { changeId, changedBy, changedAt } : null,
    })),
    playOffs: playOffs.map(({ playOffId, title, date, bestOf, homeId, awayId, venue = null, result, changeId, changedBy, changedAt }) => ({
      playOffId,
      title,
      date,
      bestOf,
      home: sideOf(homeId),
      away: sideOf(awayId),
      venue,
      result,
      manage: isAdministrator ? { changeId, changedBy, changedAt } : null,
    })),
    standings: standings(ranked(teams), played, rules, decidersOf(playOffs, division)),
    stats: divisionStats(played),
    version,
  };
}

type Answer = { status: number; body: unknown };
const failed = (status: number): Answer => ({ status, body: { message: "failed" } });

const byIdOrAddress = (leagues: FakeLeague[], idOrAddress: string) =>
  leagues.find(({ leagueId, address, oldAddresses = [] }) => [leagueId, address, ...oldAddresses].includes(idOrAddress.toLowerCase()));

/** The two routes that need no sign-in: the same 404 for whatever they don't show. */
function answerPublic(leagues: FakeLeague[], segments: string[]): Answer {
  const league = byIdOrAddress(leagues, segments[1]!);
  if (league === undefined || !league.isPublic || !hasStarted(league)) return failed(404);
  if (segments.length === 2) return { status: 200, body: publicView(league, false) };
  const season = league.seasons.find((stored) => stored.seasonId === segments[3] && stored.status !== "draft");
  if (season === undefined) return failed(404);
  const division: Partial<PlayedDivision> = divisionView(league, season, Number(segments[5]), false);
  delete division.version;
  return { status: 200, body: { ...division, results: division.results!.map((result) => ({ ...result, manage: undefined })), playOffs: division.playOffs!.map((playOff) => ({ ...playOff, manage: undefined })) } };
}

function answerInvitations(leagues: FakeLeague[], caller: string, action: string, code: string): Answer {
  const league = leagues.find(({ invitations = [] }) => invitations.some((invitation) => invitation.code === code));
  if (league === undefined) return failed(404);
  const isAdministrator = administratorsOf(league, caller).some(({ isYou }) => isYou);
  if (action === "check") return { status: 200, body: { name: league.name, address: league.address, isAdministrator } };
  if (!isAdministrator) {
    league.others = [...(league.others ?? []), { adminId: `admin-${caller}`, subject: caller, name: "New Helper" }];
    league.invitations = league.invitations!.filter((invitation) => invitation.code !== code);
    league.version++;
  }
  return { status: 200, body: leagueView(league, caller) };
}

const DAY_MS = 24 * 60 * 60 * 1000;
let changes = 0;

/** league-service's routes. A new league is added to `leagues`, and a deleted one taken off. A code that's used is taken off `codes`. */
export function answerLeagues(leagues: FakeLeague[], codes: string[], caller: string, method: string, path: string, body: unknown): Answer {
  const [pathname, query] = path.split("?") as [string, string?];
  const segments = pathname.split("/").slice(1).map(decodeURIComponent);
  if (segments[0] === "public") return answerPublic(leagues, segments.slice(1));
  if (segments[0] === "league-invitations") return answerInvitations(leagues, caller, segments[1]!, (body as { code: string }).code);
  const isFree = (address: string) => addressProblem(address) === null && byIdOrAddress(leagues, address) === undefined;
  if (segments[0] === "league-addresses") return { status: 200, body: { isFree: isFree(segments[1]!) } };

  if (method === "GET" && segments.length === 1) {
    const list = new URLSearchParams(query).get("list");
    const isListed = (league: FakeLeague) => {
      if (list === "mine") return administratorsOf(league, caller).some(({ isYou }) => isYou);
      const isLive = league.seasons.some((season) => season.status === "live");
      return hasStarted(league) && isLive === (list === "active");
    };
    return { status: 200, body: { leagues: leagues.filter(isListed).map(summary) } };
  }
  if (method === "POST" && segments.length === 1) {
    const { divisions, divisionNames, rules, code, ...request } = body as CreateLeagueRequest;
    const existing = leagues.find((league) => league.leagueId === request.leagueId);
    if (existing) return { status: 201, body: leagueView(existing, caller) };
    if (!codes.includes(code)) return failed(403);
    if (!isFree(request.address)) return failed(409);
    codes.splice(codes.indexOf(code), 1);
    const league: FakeLeague = { ...request, creatorSubject: caller, setup: { divisions, divisionNames, rules }, seasons: [], seasonsAllowed: 1, version: 1 };
    leagues.push(league);
    return { status: 201, body: leagueView(league, caller) };
  }

  const league = byIdOrAddress(leagues, segments[1]!);
  if (league === undefined) return failed(404);
  const you = administratorsOf(league, caller).find(({ isYou }) => isYou);
  if (you === undefined && !hasStarted(league)) return failed(404);
  if (method === "GET" && segments.length === 2) return { status: 200, body: leagueView(league, caller) };
  const season = league.seasons.find((stored) => stored.seasonId === segments[3]);
  if (method === "GET" && season !== undefined && segments[4] === "divisions") {
    if (you === undefined && season.status === "draft") return failed(404);
    return { status: 200, body: divisionView(league, season, Number(segments[5]), you !== undefined) };
  }
  if (you === undefined) return failed(403);

  /** The league as it now is, after a change to it. */
  const changed = (status = 200): Answer => {
    league.version++;
    return { status, body: leagueView(league, caller) };
  };
  if (method === "PUT" && segments.length === 2) {
    const { expectedVersion, address, ...edit } = body as EditLeagueRequest;
    const own = [league.address, ...(league.oldAddresses ?? [])];
    if (expectedVersion !== league.version || !(own.includes(address) || isFree(address))) return failed(409);
    Object.assign(league, edit, { address, oldAddresses: own.filter((other) => other !== address) });
    return changed();
  }
  if (method === "DELETE" && segments.length === 2) {
    if (!you.isCreator) return failed(403);
    leagues.splice(leagues.indexOf(league), 1);
    return { status: 204, body: null };
  }
  if (segments[2] === "invitations") {
    if (!you.isCreator) return failed(403);
    const invitations = league.invitations ?? [];
    if (method === "DELETE") {
      league.invitations = invitations.filter((invitation) => invitation.invitationId !== segments[3]);
      return changed();
    }
    const code = INVITATION_CODE.slice(1) + String.fromCharCode(98 + invitations.length);
    const now = Date.now();
    const dates = { createdAt: new Date(now).toISOString(), expiresAt: new Date(now + 7 * DAY_MS).toISOString() };
    league.invitations = [...invitations, { invitationId: `invitation${++changes}`, code, ...dates }];
    return { status: 201, body: { code, league: changed().body } };
  }
  if (segments[2] === "administrators") {
    const removed = league.others?.find((other) => other.adminId === segments[3]);
    if (removed === undefined) return failed(404);
    if (!you.isCreator && removed.subject !== caller) return failed(403);
    league.others = league.others!.filter((other) => other !== removed);
    return removed.subject === caller && !hasStarted(league) ? { status: 204, body: null } : changed();
  }
  if (method === "POST" && segments.length === 3) {
    const { divisions, rules, expectedVersion, code = "", ...request } = body as CreateSeasonRequest;
    if (league.seasons.some((stored) => stored.seasonId === request.seasonId)) return { status: 201, body: leagueView(league, caller) };
    if (expectedVersion !== league.version || league.seasons.some((stored) => stored.status === "draft")) return failed(409);
    if (league.seasonsAllowed > 0) league.seasonsAllowed--;
    else if (codes.includes(code)) codes.splice(codes.indexOf(code), 1);
    else return failed(403);
    league.seasons.push({ ...request, status: "draft", divisions: divisions.map((teams) => ({ teams, fixtures: [], version: 1 })) });
    league.setup = { divisions, divisionNames: request.divisionNames, rules };
    return changed(201);
  }

  if (season === undefined) return failed(404);
  if (segments[6] === "play-offs") {
    const playOffId = segments[7]!;
    const playOffs = season.playOffs ?? [];
    const existing = playOffs.find((other) => other.playOffId === playOffId);
    const others = playOffs.filter((other) => other !== existing);
    if (season.status !== "complete") return failed(409);
    if (method === "DELETE") {
      season.playOffs = others;
    } else {
      const { expectedChangeId, ...playOff } = body as SavePlayOffRequest;
      if ((existing?.changeId ?? null) !== expectedChangeId) return failed(409);
      season.playOffs = [...others, { ...playOff, playOffId, changeId: `change${++changes}`, changedBy: you.name, changedAt: new Date().toISOString() }];
    }
    return { status: 200, body: divisionView(league, season, Number(segments[5]), true) };
  }
  if (method === "DELETE") {
    if (season.status !== "draft") return failed(409);
    league.seasons = league.seasons.filter((other) => other !== season);
    league.seasonsAllowed++;
    return changed();
  }
  if (segments.length === 4) {
    const { expectedVersion, ...edit } = body as { name: string; startDate: string; divisionNames?: string[]; expectedVersion: number };
    if (expectedVersion !== league.version) return failed(409);
    Object.assign(season, edit);
    if (edit.divisionNames !== undefined) league.setup = { ...league.setup, divisionNames: edit.divisionNames };
    return changed();
  }
  if (segments[4] === "status") {
    const { status, expectedVersion } = body as { status: SeasonStatus; expectedVersion: number };
    const isEmpty = season.divisions.some((division) => division.fixtures.length === 0);
    const hasOther = status !== "complete" && league.seasons.some((other) => other.status === status);
    const hasResults = season.divisions.some((division) => Object.keys(division.results ?? {}).length > 0);
    if (expectedVersion !== league.version || hasOther || isEmpty || (status === "draft" && hasResults)) return failed(409);
    season.status = status;
    return changed();
  }
  const number = Number(segments[5]);
  const division = season.divisions[number - 1]!;
  const show = (): Answer => ({ status: 200, body: divisionView(league, season, number, true) });
  if (segments[8] === "result") {
    const { result, expectedChangeId } = body as { result: MatchResult | null; expectedChangeId: string | null };
    const { [segments[7]!]: existing, ...others } = division.results ?? {};
    if (season.status !== "live" || (existing?.changeId ?? null) !== expectedChangeId) return failed(409);
    const change = { changeId: `change${++changes}`, changedBy: you.name, changedAt: new Date().toISOString() };
    division.results = result === null ? others : { ...others, [segments[7]!]: { ...result, ...change } };
    return show();
  }
  const { expectedVersion } = body as { expectedVersion: number };
  if (expectedVersion !== division.version || season.status === "complete") return failed(409);
  division.version++;
  if (segments[8] === "removal") {
    const { removal } = body as { removal: Removal | null };
    division.removed = { ...division.removed };
    if (removal === null) delete division.removed[segments[7]!];
    else division.removed[segments[7]!] = removal;
  } else if (segments[6] === "teams") {
    const { name } = body as { name: string };
    division.teams = division.teams.map((team, index) => (segments[7] === `t${index + 1}` ? name : team));
    league.version++;
  } else {
    const { fixtures, freeWeeks } = body as { fixtures: Fixture[]; freeWeeks: FreeWeek[] };
    Object.assign(division, { fixtures, freeWeeks });
  }
  return show();
}
