import { asJson, readOpenly, send } from "@/lib/api-request";
import {
  type Format,
  type InvitedTo,
  type OwnRegistration,
  readInvitedTo,
  readNewInvitation,
  readOwnRegistrations,
  readPublicTournament,
  readTournament,
  readTournamentPage,
  readVenues,
  type Result,
  type Tournament,
  type TournamentPage,
  type Venue,
} from "@/lib/tournament";
import { type Champion, type Destination, readChampion, readPairing } from "@/lib/tournament-boards";
import type { Phase } from "@/lib/tournament-time";
import { readMatchHistoryDetail } from "@/lib/match-responses";
import { readLiveMatch, type Watched } from "@/lib/live-match";
import type { MatchHistoryDetail } from "@/lib/types";

/*
 * Tournaments through match-engine's API (spec: tournaments, D9; tournament-board-scoring, D27-D32). Every call throws on failure; an ApiRequestError
 * says which status it failed with, so a screen can tell a deleted tournament (404) or a change made elsewhere first
 * (409) from match-engine being down.
 */

/** POST /tournaments. The ID is made here, so a resend makes one tournament (D9). */
export interface CreateTournamentRequest {
  tournamentId: string;
  name: string;
  venueName: string;
  /** An instant in UTC. */
  startsAt: string;
  format: Format;
  /** Any number: more can be added until the draw (spec: tournament-registration). */
  players: string[];
  /** A knockout's only: one with groups has its maximum in `groupStage`. */
  maxPlayers?: number;
  /** Whether players can register themselves (spec: tournament-registration, D24). */
  isRegistrationOpen: boolean;
  /** Absent: draw only. `liveViewing`: Draw, scoring & live viewing (tournament-live-viewing, D4). */
  scoring?: { startingScore: number; boardCount: number; liveViewing?: true };
  /** Groups before the knockout, whose format is `format`. Instead of `scoring` (spec: group-tournaments, D1). */
  groupStage?: { maxPlayers: number; groupCount: number; advancing: number; bestOf: number; startingScore: number };
  /** With groups only: whether anyone with the link can view it once it's drawn (D30). */
  isPublic?: boolean;
  /** Used up by creating it (spec: creation-codes, D1). */
  code: string;
}

/**
 * What can be changed before the draw (D30): the start, and a knockout's maximum, or with groups those and the knockout's
 * format (group-tournaments, D5). Players are changed by themselves (spec: tournament-registration, D16).
 */
export type TournamentEdit = Pick<CreateTournamentRequest, "startsAt"> &
  (
    | (Required<Pick<CreateTournamentRequest, "groupStage" | "format">> & { maxPlayers?: never })
    | (Required<Pick<CreateTournamentRequest, "maxPlayers">> & { groupStage?: never; format?: never })
  );

const tournamentUrl = (tournamentId: string) => `/tournaments/${encodeURIComponent(tournamentId)}`;
const query = (parameters: Record<string, string | null>) => {
  const given = Object.entries(parameters).filter((entry): entry is [string, string] => entry[1] !== null);
  return given.length === 0 ? "" : `?${new URLSearchParams(given)}`;
};

/** Stores the tournament, not drawn yet. A 403: its code can't be used. */
export async function createTournament(request: CreateTournamentRequest): Promise<Tournament> {
  const response = await send("/tournaments", asJson("POST", request), "create the tournament");
  return readTournament(await response.json());
}

export async function fetchTournament(tournamentId: string): Promise<Tournament> {
  const response = await send(tournamentUrl(tournamentId), {}, "load the tournament");
  return readTournament(await response.json());
}

/** The same without signing in: a 404 unless it's drawn and anyone with the link can view it (spec: group-tournaments, D31). */
export async function fetchPublicTournament(tournamentId: string): Promise<Tournament> {
  const response = await readOpenly(tournamentUrl(tournamentId), "load the tournament");
  return readPublicTournament(await response.json());
}

/** Says who can view it: anyone with the link, or signed-in players only (D30). */
export async function setVisibility(tournamentId: string, isPublic: boolean, version: number): Promise<Tournament> {
  const response = await send(
    `${tournamentUrl(tournamentId)}/visibility`,
    asJson("PUT", { isPublic, expectedVersion: version }),
    "change who can view the tournament",
  );
  return readTournament(await response.json());
}

/** A match of a tournament with live viewing, as a viewer sees it (spec: tournament-live-viewing, D8). */
export async function fetchLiveMatch(tournamentId: string, matchIndex: string): Promise<Watched> {
  const response = await send(`${tournamentUrl(tournamentId)}/matches/${encodeURIComponent(matchIndex)}/live`, {}, "load the match");
  return readLiveMatch(await response.json());
}

/** Changes the start, maximum and groups before the draw, made from `version` of the tournament. */
export async function editTournament(tournamentId: string, edit: TournamentEdit, version: number): Promise<Tournament> {
  const response = await send(
    tournamentUrl(tournamentId),
    asJson("PUT", { ...edit, expectedVersion: version }),
    "save the tournament",
  );
  return readTournament(await response.json());
}

/** Gives the player a place, or puts them on the reserve list. A 409: someone in it has that name (spec: tournament-registration, D2). */
export async function register(tournamentId: string, name: string): Promise<Tournament> {
  const response = await send(`${tournamentUrl(tournamentId)}/registration`, asJson("POST", { name }), "register");
  return readTournament(await response.json());
}

/** Takes the player off whichever list they're on (D4). */
export async function withdraw(tournamentId: string): Promise<Tournament> {
  const response = await send(`${tournamentUrl(tournamentId)}/registration`, { method: "DELETE" }, "withdraw");
  return readTournament(await response.json());
}

/** Each tournament the player has registered for that hasn't been drawn (D8). */
export async function fetchOwnRegistrations(): Promise<Map<string, OwnRegistration>> {
  const response = await send("/tournament-registrations", {}, "load your registrations");
  return readOwnRegistrations(await response.json());
}

/*
 * Who's in it before the draw (spec: tournament-registration, D17-D21), for those who run it. None names a version: if
 * someone else's change gets there first, tournament-service makes this one on top of it.
 */

/** Whether players can register (D24), and how many can play. */
export async function setRegistration(tournamentId: string, settings: { isOpen: boolean; maxPlayers: number }): Promise<Tournament> {
  const response = await send(`${tournamentUrl(tournamentId)}/registration-settings`, asJson("PUT", settings), "change who can register");
  return readTournament(await response.json());
}

/** Confirms that people who registered have turned up: all of them, but for any who have withdrawn. */
export async function confirmRegistrations(tournamentId: string, registrationIds: string[]): Promise<Tournament> {
  const response = await send(`${tournamentUrl(tournamentId)}/registrations/confirm`, asJson("POST", { registrationIds }), "confirm the players");
  return readTournament(await response.json());
}

/** Puts someone confirmed back on the registered list. */
export async function unconfirmRegistration(tournamentId: string, registrationId: string): Promise<Tournament> {
  const url = `${tournamentUrl(tournamentId)}/registrations/${encodeURIComponent(registrationId)}/unconfirm`;
  const response = await send(url, { method: "POST" }, "move the player back");
  return readTournament(await response.json());
}

/** Takes off someone who registered, whichever list they're on. */
export async function removeRegistration(tournamentId: string, registrationId: string): Promise<Tournament> {
  const url = `${tournamentUrl(tournamentId)}/registrations/${encodeURIComponent(registrationId)}`;
  const response = await send(url, { method: "DELETE" }, "remove the player");
  return readTournament(await response.json());
}

/** Adds players by hand, confirmed: all of them, or none. */
export async function addPlayers(tournamentId: string, names: string[]): Promise<Tournament> {
  const response = await send(`${tournamentUrl(tournamentId)}/players`, asJson("POST", { names }), "add the players");
  return readTournament(await response.json());
}

/** Takes off someone added by hand. */
export async function removeAddedPlayer(tournamentId: string, name: string): Promise<Tournament> {
  const response = await send(`${tournamentUrl(tournamentId)}/players/remove`, asJson("POST", { name }), "remove the player");
  return readTournament(await response.json());
}

/** Makes the draw for `version` of the tournament: once only. */
export async function makeDraw(tournamentId: string, version: number): Promise<Tournament> {
  const response = await send(`${tournamentUrl(tournamentId)}/draw`, asJson("POST", { expectedVersion: version }), "make the draw");
  return readTournament(await response.json());
}

/** Enters, changes or (with null) clears a match's result, made from `version` of the tournament. */
export async function recordResult(
  tournamentId: string,
  matchIndex: number,
  result: Result | null,
  version: number,
): Promise<Tournament> {
  const response = await send(
    `${tournamentUrl(tournamentId)}/matches/${matchIndex}`,
    asJson("PUT", { result, expectedVersion: version }),
    "save the result",
  );
  return readTournament(await response.json());
}

/** Opens or closes boards, from `version` of a scored tournament: always 1 to `boardCount`. */
export async function setBoardCount(tournamentId: string, boardCount: number, version: number): Promise<Tournament> {
  const response = await send(
    `${tournamentUrl(tournamentId)}/boards`,
    asJson("PUT", { boardCount, expectedVersion: version }),
    "change the number of boards",
  );
  return readTournament(await response.json());
}

/** Moves a match, from `version` of a scored tournament. Putting one that's being played on hold abandons it. */
export async function moveMatch(
  tournamentId: string,
  matchIndex: number,
  to: Destination,
  version: number,
): Promise<Tournament> {
  const response = await send(
    `${tournamentUrl(tournamentId)}/matches/${matchIndex}/schedule`,
    asJson("PUT", { to, expectedVersion: version }),
    "move the match",
  );
  return readTournament(await response.json());
}

/** A new code that pairs one device to a board, once. The device paired now stays paired until it's used. */
export async function createPairing(tournamentId: string, board: number): Promise<string> {
  const response = await send(`${tournamentUrl(tournamentId)}/boards/${board}/pairing`, { method: "POST" }, "pair the board");
  return readPairing(await response.json());
}

/** Cuts off a board's device at once. */
export async function unpairBoard(tournamentId: string, board: number): Promise<void> {
  await send(`${tournamentUrl(tournamentId)}/boards/${board}/pairing`, { method: "DELETE" }, "unpair the board");
}

/** A match a board scored, as the match history has one: the player is the top one. `isPublic`: without signing in. */
export async function fetchMatchStats(tournamentId: string, matchIndex: number, isPublic = false): Promise<MatchHistoryDetail> {
  const path = `${tournamentUrl(tournamentId)}/matches/${matchIndex}/stats`;
  const what = "load the match's stats";
  const response = await (isPublic ? readOpenly(path, what) : send(path, {}, what));
  return readMatchHistoryDetail(await response.json());
}

/** The winner's whole tournament. `isPublic`: without signing in. */
export async function fetchChampion(tournamentId: string, isPublic = false): Promise<Champion> {
  const path = `${tournamentUrl(tournamentId)}/champion`;
  const what = "load the winner's stats";
  const response = await (isPublic ? readOpenly(path, what) : send(path, {}, what));
  return readChampion(await response.json());
}

/** Corrects the name of the player on `line` of the draw, made from `version` of the tournament. */
export async function renamePlayer(tournamentId: string, line: number, name: string, version: number): Promise<Tournament> {
  const response = await send(
    `${tournamentUrl(tournamentId)}/players/${line}`,
    asJson("PUT", { name, expectedVersion: version }),
    "rename the player",
  );
  return readTournament(await response.json());
}

/** Records who was nearest the bull, best first, in a group numbered from 1 (spec: group-tournaments, D35). */
export async function recordBull(tournamentId: string, group: number, seats: number[], version: number): Promise<Tournament> {
  const url = `${tournamentUrl(tournamentId)}/groups/${group}/bull`;
  const response = await send(url, asJson("PUT", { seats, expectedVersion: version }), "save nearest the bull");
  return readTournament(await response.json());
}

/** Chooses who marks a match: a player, by seat, or a volunteer (D45). */
export async function chooseMarker(
  tournamentId: string,
  matchIndex: number,
  marker: number | "volunteer",
  version: number,
): Promise<Tournament> {
  const url = `${tournamentUrl(tournamentId)}/matches/${matchIndex}/marker`;
  const response = await send(url, asJson("PUT", { marker, expectedVersion: version }), "change the marker");
  return readTournament(await response.json());
}

/** Takes a player out of their group: none of their matches count (D15). */
export async function removePlayer(tournamentId: string, seat: number, version: number): Promise<Tournament> {
  const url = `${tournamentUrl(tournamentId)}/players/${seat}`;
  const response = await send(url, asJson("DELETE", { expectedVersion: version }), "remove the player");
  return readTournament(await response.json());
}

export async function deleteTournament(tournamentId: string): Promise<void> {
  await send(tournamentUrl(tournamentId), { method: "DELETE" }, "delete the tournament");
}

/** Makes an invitation to help run a tournament. This is the only time its code is known (spec: group-tournaments, D52). */
export async function createInvitation(tournamentId: string): Promise<{ code: string; tournament: Tournament }> {
  const response = await send(`${tournamentUrl(tournamentId)}/invitations`, { method: "POST" }, "make an invitation");
  return readNewInvitation(await response.json());
}

export async function cancelInvitation(tournamentId: string, invitationId: string): Promise<Tournament> {
  const url = `${tournamentUrl(tournamentId)}/invitations/${encodeURIComponent(invitationId)}`;
  const response = await send(url, { method: "DELETE" }, "cancel the invitation");
  return readTournament(await response.json());
}

/** Removes an administrator, or lets the caller leave (D54). */
export async function removeAdministrator(tournamentId: string, adminId: string): Promise<Tournament> {
  const url = `${tournamentUrl(tournamentId)}/administrators/${encodeURIComponent(adminId)}`;
  const response = await send(url, { method: "DELETE" }, "remove the administrator");
  return readTournament(await response.json());
}

/** The tournament an invitation is to, without using it: a 404 if it can't be used (D53). */
export async function checkInvitation(code: string): Promise<InvitedTo> {
  const response = await send("/tournament-invitations/check", asJson("POST", { code }), "check the invitation");
  return readInvitedTo(await response.json());
}

/** Uses an invitation: the caller now helps to run the tournament. */
export async function acceptInvitation(code: string): Promise<Tournament> {
  const response = await send("/tournament-invitations/accept", asJson("POST", { code }), "accept the invitation");
  return readTournament(await response.json());
}

/** A tab of the list: the first page, or the one after `cursor`. */
export async function fetchTournaments(tab: Phase, cursor: string | null): Promise<TournamentPage> {
  const response = await send(`/tournaments${query({ tab, cursor })}`, {}, "load the tournaments");
  return readTournamentPage(await response.json());
}

/** A venue's tournaments, latest start first: the first page, or the one after `cursor`. */
export async function fetchVenueTournaments(venueKey: string, cursor: string | null): Promise<TournamentPage> {
  const response = await send(
    `/venues/${encodeURIComponent(venueKey)}/tournaments${query({ cursor })}`,
    {},
    "load the venue's tournaments",
  );
  return readTournamentPage(await response.json());
}

export async function fetchVenues(): Promise<Venue[]> {
  const response = await send("/venues", {}, "load the venues");
  return readVenues(await response.json());
}
