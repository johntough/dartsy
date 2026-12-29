import { asJson, send } from "@/lib/api-request";
import { replaceFixture } from "@/lib/fixtures";
import {
  type Division,
  type Fixture,
  type InvitedTo,
  type League,
  type LeagueSummary,
  type MatchResult,
  type PlayedDivision,
  readDivision,
  readInvitedTo,
  readIsFree,
  readLeague,
  readLeagues,
  readNewInvitation,
  readPlayedDivision,
  readPublicDivision,
  readPublicLeague,
  type Removal,
  type Rules,
  type Schedule,
  type SeasonStatus,
} from "@/lib/league";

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
  divisionNames?: string[] | undefined;
  /** Each division's. */
  rules: Rules[];
  /** What lets them create it and its first season (creation-codes, D20). A 403 if it can't be used. */
  code: string;
}

/** POST /leagues/{leagueId}/seasons. Its ID is made here too. */
export interface CreateSeasonRequest {
  seasonId: string;
  name: string;
  startDate: string;
  divisions: string[][];
  divisionNames?: string[] | undefined;
  /** Each division's. */
  rules: Rules[];
  /** The league's. */
  expectedVersion: number;
  /** Needed if the league has no season left to create (creation-codes, D21). A 403 if it can't be used. */
  code?: string;
}

/** PUT /leagues/{leagueId}. */
export interface EditLeagueRequest {
  name: string;
  description: string;
  address: string;
  isPublic: boolean;
  expectedVersion: number;
}

/** The lists of leagues (D2). */
export type LeagueList = "active" | "finished" | "mine";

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

/** By ID or address. */
export async function fetchLeague(idOrAddress: string): Promise<League> {
  const response = await send(leagueUrl(idOrAddress), {}, "load the league");
  return readLeague(await response.json());
}

/** The same for someone who isn't signed in: a 404 if it's not for them, whatever the reason (D38). */
export async function fetchPublicLeague(idOrAddress: string): Promise<League> {
  const response = await send(`/public${leagueUrl(idOrAddress)}`, {}, "load the league");
  return readPublicLeague(await response.json());
}

/** Every league in a list, by name. */
export async function fetchLeagues(list: LeagueList): Promise<LeagueSummary[]> {
  const response = await send(`/leagues?list=${list}`, {}, "load the leagues");
  return readLeagues(await response.json());
}

/** Its name, description, address and who can view. A 409 is an address that has been taken, or a change since. */
export async function editLeague(leagueId: string, request: EditLeagueRequest): Promise<League> {
  const response = await send(leagueUrl(leagueId), asJson("PUT", request), "save the league");
  return readLeague(await response.json());
}

/** Deletes a league and everything in it: a 202 means there's more to go, so it's asked again (D37). */
export async function deleteLeague(leagueId: string): Promise<void> {
  let status: number;
  do {
    ({ status } = await send(leagueUrl(leagueId), { method: "DELETE" }, "delete the league"));
  } while (status === 202);
}

/** Makes a draft season with no fixtures. */
export async function createSeason(leagueId: string, request: CreateSeasonRequest): Promise<League> {
  const response = await send(`${leagueUrl(leagueId)}/seasons`, asJson("POST", request), "create the season");
  return readLeague(await response.json());
}

/** Its name; and its start date, while it's a draft. From `version` of the league. */
export async function editSeason(
  leagueId: string,
  seasonId: string,
  edit: { name: string; startDate: string; divisionNames?: string[] },
  version: number,
): Promise<League> {
  const response = await send(seasonUrl(leagueId, seasonId), asJson("PUT", { ...edit, expectedVersion: version }), "save the season");
  return readLeague(await response.json());
}

/** Deletes a draft. */
export async function deleteSeason(leagueId: string, seasonId: string): Promise<League> {
  const response = await send(seasonUrl(leagueId, seasonId), { method: "DELETE" }, "delete the season");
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

/** A division with its results, table and stats. */
export async function fetchPlayedDivision(leagueId: string, seasonId: string, division: number): Promise<PlayedDivision> {
  const response = await send(`${seasonUrl(leagueId, seasonId)}/divisions/${division}`, {}, "load the division");
  return readPlayedDivision(await response.json());
}

/** The same for someone who isn't signed in. */
export async function fetchPublicDivision(leagueId: string, seasonId: string, division: number): Promise<PlayedDivision> {
  const response = await send(`/public${seasonUrl(leagueId, seasonId)}/divisions/${division}`, {}, "load the division");
  return readPublicDivision(await response.json());
}

/** Enters or corrects a match's result, or clears it with null, in place of the one with `changeId` (null for none). */
export async function saveResult(
  leagueId: string,
  { season, division }: PlayedDivision,
  fixtureId: string,
  result: MatchResult | null,
  changeId: string | null,
): Promise<PlayedDivision> {
  const response = await send(
    `${seasonUrl(leagueId, season.seasonId)}/divisions/${division}/fixtures/${encodeURIComponent(fixtureId)}/result`,
    asJson("PUT", { result, expectedChangeId: changeId }),
    "save the result",
  );
  return readPlayedDivision(await response.json());
}

export interface SavePlayOffRequest {
  title: string;
  date: string;
  bestOf: number;
  /** With its division: "2/t3". */
  homeId: string;
  awayId: string;
  /** A neutral venue's name, or null at the home team's (D51). */
  venue?: string | null | undefined;
  result: MatchResult | null;
  /** That of the one being changed, or null for a new one. */
  expectedChangeId: string | null;
}

const playOffUrl = (leagueId: string, { season, division }: PlayedDivision, playOffId: string) =>
  `${seasonUrl(leagueId, season.seasonId)}/divisions/${division}/play-offs/${encodeURIComponent(playOffId)}`;

/** Makes or changes a play-off, with its result once there is one (D48). Returns `shown`, the division showing. */
export async function savePlayOff(leagueId: string, shown: PlayedDivision, playOffId: string, request: SavePlayOffRequest): Promise<PlayedDivision> {
  const response = await send(playOffUrl(leagueId, shown, playOffId), asJson("PUT", request), "save the play-off");
  return readPlayedDivision(await response.json());
}

/** Deletes one, and returns the same. */
export async function deletePlayOff(leagueId: string, shown: PlayedDivision, playOffId: string): Promise<PlayedDivision> {
  const response = await send(playOffUrl(leagueId, shown, playOffId), { method: "DELETE" }, "delete the play-off");
  return readPlayedDivision(await response.json());
}

/** Renames a team, from the division as it was read. Changes the league's version too. */
/** Removes a team part way through a season, or, with null, puts it back (D50). */
export async function removeTeam(leagueId: string, { season, division, version }: PlayedDivision, teamId: string, removal: Removal | null): Promise<PlayedDivision> {
  const response = await send(
    `${seasonUrl(leagueId, season.seasonId)}/divisions/${division}/teams/${encodeURIComponent(teamId)}/removal`,
    asJson("PUT", { removal, expectedVersion: version }),
    removal === null ? "put the team back" : "remove the team",
  );
  return readPlayedDivision(await response.json());
}

export async function renameTeam(
  leagueId: string,
  { season, division, version }: PlayedDivision,
  teamId: string,
  name: string,
): Promise<PlayedDivision> {
  const response = await send(
    `${seasonUrl(leagueId, season.seasonId)}/divisions/${division}/teams/${encodeURIComponent(teamId)}`,
    asJson("PUT", { name, expectedVersion: version }),
    "rename the team",
  );
  return readPlayedDivision(await response.json());
}

/** Saves all of a division's fixtures, in place of those in `version` of the division. */
export async function saveFixtures(
  leagueId: string,
  seasonId: string,
  division: number,
  schedule: Schedule,
  version: number,
): Promise<Division> {
  return readDivision(await putFixtures(leagueId, seasonId, division, schedule, version));
}

/** Rearranges or postpones one match (D49), from the league's page. */
export async function saveFixture(leagueId: string, division: PlayedDivision, changed: Fixture): Promise<PlayedDivision> {
  const schedule = { fixtures: replaceFixture(division.fixtures, changed), freeWeeks: division.freeWeeks };
  return readPlayedDivision(await putFixtures(leagueId, division.season.seasonId, division.division, schedule, division.version));
}

async function putFixtures(leagueId: string, seasonId: string, division: number, { fixtures, freeWeeks }: Schedule, version: number): Promise<unknown> {
  const response = await send(
    `${seasonUrl(leagueId, seasonId)}/divisions/${division}/fixtures`,
    asJson("PUT", { fixtures, freeWeeks, expectedVersion: version }),
    "save the fixtures",
  );
  return response.json();
}

/** Makes an invitation to run a league. This is the only time its code is known (D42). */
export async function createInvitation(leagueId: string): Promise<{ code: string; league: League }> {
  const response = await send(`${leagueUrl(leagueId)}/invitations`, { method: "POST" }, "make an invitation");
  return readNewInvitation(await response.json());
}

export async function cancelInvitation(leagueId: string, invitationId: string): Promise<League> {
  const response = await send(
    `${leagueUrl(leagueId)}/invitations/${encodeURIComponent(invitationId)}`,
    { method: "DELETE" },
    "cancel the invitation",
  );
  return readLeague(await response.json());
}

/** Removes an administrator, or lets the caller leave: null if they can't see the league any more (D44). */
export async function removeAdministrator(leagueId: string, adminId: string): Promise<League | null> {
  const response = await send(
    `${leagueUrl(leagueId)}/administrators/${encodeURIComponent(adminId)}`,
    { method: "DELETE" },
    "remove the administrator",
  );
  return response.status === 204 ? null : readLeague(await response.json());
}

/** The league an invitation is to, without using it: a 404 if it can't be used (D43). */
export async function checkInvitation(code: string): Promise<InvitedTo> {
  const response = await send("/league-invitations/check", asJson("POST", { code }), "check the invitation");
  return readInvitedTo(await response.json());
}

/** Uses an invitation: the caller now runs the league. */
export async function acceptInvitation(code: string): Promise<League> {
  const response = await send("/league-invitations/accept", asJson("POST", { code }), "accept the invitation");
  return readLeague(await response.json());
}
