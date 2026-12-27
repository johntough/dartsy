import { asJson, send } from "@/lib/api-request";
import { type Division, type Fixture, type League, readDivision, readIsFree, readLeague, type Rules, type SeasonStatus } from "@/lib/league";

/*
 * Leagues through league-service's API (spec: leagues). Every call throws on failure, with an ApiRequestError if it was
 * answered. A change is made from the version that was read, and is a 409 if there's been another since (D36).
 */

/** POST /leagues. The ID is made here, so a resend makes one league (D5). */
export interface CreateLeagueRequest {
  leagueId: string;
  name: string;
  description: string;
  address: string;
  isPublic: boolean;
  /** Each division's teams, Division 1 first. */
  divisions: string[][];
  rules: Rules;
}

/** POST /leagues/{leagueId}/seasons. Its ID is made here too. */
export interface CreateSeasonRequest {
  seasonId: string;
  name: string;
  startDate: string;
  divisions: string[][];
  rules: Rules;
  /** The league's. */
  expectedVersion: number;
}

const leagueUrl = (leagueId: string) => `/leagues/${encodeURIComponent(leagueId)}`;
const seasonUrl = (leagueId: string, seasonId: string) => `${leagueUrl(leagueId)}/seasons/${encodeURIComponent(seasonId)}`;

/** A 409 is an address that has been taken: or, once in a blue moon, someone else's league with this ID. */
export async function createLeague(request: CreateLeagueRequest): Promise<League> {
  const response = await send("/leagues", asJson("POST", request), "create the league");
  return readLeague(await response.json());
}

/** Whether a new league could have an address. */
export async function isAddressFree(address: string): Promise<boolean> {
  const response = await send(`/league-addresses/${encodeURIComponent(address)}`, {}, "check the address");
  return readIsFree(await response.json());
}

export async function fetchLeague(leagueId: string): Promise<League> {
  const response = await send(leagueUrl(leagueId), {}, "load the league");
  return readLeague(await response.json());
}

/** Makes a draft season with no fixtures. */
export async function createSeason(leagueId: string, request: CreateSeasonRequest): Promise<League> {
  const response = await send(`${leagueUrl(leagueId)}/seasons`, asJson("POST", request), "create the season");
  return readLeague(await response.json());
}

/** Makes a season live, for one, from `version` of the league. */
export async function setSeasonStatus(leagueId: string, seasonId: string, status: SeasonStatus, version: number): Promise<League> {
  const response = await send(
    `${seasonUrl(leagueId, seasonId)}/status`,
    asJson("PUT", { status, expectedVersion: version }),
    "change the season",
  );
  return readLeague(await response.json());
}

export async function fetchDivision(leagueId: string, seasonId: string, division: number): Promise<Division> {
  const response = await send(`${seasonUrl(leagueId, seasonId)}/divisions/${division}`, {}, "load the division");
  return readDivision(await response.json());
}

/** Saves all of a division's fixtures, in place of those in `version` of the division. */
export async function saveFixtures(
  leagueId: string,
  seasonId: string,
  division: number,
  fixtures: readonly Fixture[],
  version: number,
): Promise<Division> {
  const response = await send(
    `${seasonUrl(leagueId, seasonId)}/divisions/${division}/fixtures`,
    asJson("PUT", { fixtures, expectedVersion: version }),
    "save the fixtures",
  );
  return readDivision(await response.json());
}
