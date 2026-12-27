import type { Division, Fixture, League, Rules, SeasonStatus } from "@/lib/league";
import type { CreateLeagueRequest, CreateSeasonRequest } from "@/lib/league-requests";
import { addressProblem } from "@/lib/league-setup";

/*
 * Leagues for the fake match-engine (fake-match-engine.ts): a small model of league-service's, enough to answer the UI's
 * requests as it does. The contract test (src/lib/league.contract.test.ts) checks the real responses.
 */

export interface FakeSeason {
  seasonId: string;
  name: string;
  startDate: string;
  status: SeasonStatus;
  /** Each division's, Division 1 first. A team's ID is its place: t1, t2... */
  divisions: { teams: string[]; fixtures: Fixture[]; version: number }[];
}

export interface FakeLeague {
  leagueId: string;
  creatorSubject: string;
  name: string;
  description: string;
  address: string;
  isPublic: boolean;
  setup: { divisions: string[][]; rules: Rules };
  seasons: FakeSeason[];
  version: number;
}

export const LEAGUE_ID = "00000000-0000-4000-8000-0000000000c1";
export const SEASON_ID = "00000000-0000-4000-8000-0000000000d1";

/** Alice's league of two divisions, with no season yet. */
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
      rules: { bestOf: 12, win: 3, draw: 1 },
    },
    seasons: [],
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

function leagueView(league: FakeLeague, caller: string): League {
  const { leagueId, name, address, setup, version } = league;
  const isCreator = league.creatorSubject === caller;
  return {
    leagueId,
    name,
    address,
    seasons: league.seasons
      .filter((season) => isCreator || season.status !== "draft")
      .map((season) => ({ seasonId: season.seasonId, name: season.name, status: season.status, divisionCount: season.divisions.length })),
    manage: isCreator ? { version, setup } : null,
  };
}

function divisionView(season: FakeSeason, division: number): Division {
  const { seasonId, name, startDate, status } = season;
  const { teams, fixtures, version } = season.divisions[division - 1]!;
  return {
    season: { seasonId, name, startDate, status },
    division,
    teams: teams.map((team, index) => ({ teamId: `t${index + 1}`, name: team })),
    fixtures: fixtures.toSorted((a, b) => a.date.localeCompare(b.date)),
    version,
  };
}

type Answer = { status: number; body: unknown };
const failed = (status: number): Answer => ({ status, body: { message: "failed" } });

/** league-service's routes for making leagues and seasons and editing fixtures. A new league is added to `leagues`. */
export function answerLeagues(leagues: FakeLeague[], caller: string, method: string, path: string, body: unknown): Answer {
  const segments = path.split("/").slice(1).map(decodeURIComponent);
  const isFree = (address: string) => addressProblem(address) === null && !leagues.some((league) => league.address === address);
  if (segments[0] === "league-addresses") return { status: 200, body: { isFree: isFree(segments[1]!) } };

  if (method === "POST" && segments.length === 1) {
    const { divisions, rules, ...request } = body as CreateLeagueRequest;
    const existing = leagues.find((league) => league.leagueId === request.leagueId);
    if (existing) return { status: 201, body: leagueView(existing, caller) };
    if (!isFree(request.address)) return failed(409);
    const league: FakeLeague = { ...request, creatorSubject: caller, setup: { divisions, rules }, seasons: [], version: 1 };
    leagues.push(league);
    return { status: 201, body: leagueView(league, caller) };
  }

  const league = leagues.find((stored) => stored.leagueId === segments[1]);
  if (league === undefined) return failed(404);
  if (method === "GET" && segments.length === 2) return { status: 200, body: leagueView(league, caller) };
  const season = league.seasons.find((stored) => stored.seasonId === segments[3]);
  if (method === "GET" && season !== undefined && segments[4] === "divisions") {
    return { status: 200, body: divisionView(season, Number(segments[5])) };
  }
  if (league.creatorSubject !== caller) return failed(403);

  if (method === "POST" && segments.length === 3) {
    const { divisions, rules, expectedVersion, ...request } = body as CreateSeasonRequest;
    if (league.seasons.some((stored) => stored.seasonId === request.seasonId)) return { status: 201, body: leagueView(league, caller) };
    if (expectedVersion !== league.version || league.seasons.some((stored) => stored.status === "draft")) return failed(409);
    league.seasons.push({ ...request, status: "draft", divisions: divisions.map((teams) => ({ teams, fixtures: [], version: 1 })) });
    league.setup = { divisions, rules };
    league.version++;
    return { status: 201, body: leagueView(league, caller) };
  }
  if (season === undefined) return failed(404);
  if (method === "PUT" && segments[4] === "status") {
    const { status, expectedVersion } = body as { status: SeasonStatus; expectedVersion: number };
    const isEmpty = season.divisions.some((division) => division.fixtures.length === 0);
    if (expectedVersion !== league.version || season.status === status || isEmpty) return failed(409);
    season.status = status;
    league.version++;
    return { status: 200, body: leagueView(league, caller) };
  }
  if (method === "PUT" && segments[6] === "fixtures") {
    const { fixtures, expectedVersion } = body as { fixtures: Fixture[]; expectedVersion: number };
    const division = season.divisions[Number(segments[5]) - 1]!;
    if (expectedVersion !== division.version || season.status === "complete") return failed(409);
    division.fixtures = fixtures;
    division.version++;
    return { status: 200, body: divisionView(season, Number(segments[5])) };
  }
  return { status: 500, body: { message: `No route for ${method} ${path}` } };
}
