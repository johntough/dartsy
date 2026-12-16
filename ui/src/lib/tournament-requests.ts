import { authFetch, MATCH_ENGINE_URL } from "@/lib/auth";
import {
  type Format,
  readTournament,
  readTournamentPage,
  readVenues,
  type Result,
  type Tournament,
  type TournamentPage,
  type Venue,
} from "@/lib/tournament";

/*
 * Tournaments through match-engine (spec: tournaments, D9). Every call throws on failure; a TournamentRequestError
 * says which status it failed with, so a screen can tell a deleted tournament (404) or a change made elsewhere first
 * (409) from match-engine being down.
 */

export class TournamentRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "TournamentRequestError";
  }
}

/** POST /tournaments. The ID is made here, so a resend makes one tournament (D9). */
export interface CreateTournamentRequest {
  tournamentId: string;
  name: string;
  venueName: string;
  format: Format;
  players: string[];
}

async function send(path: string, init: RequestInit, what: string): Promise<Response> {
  const response = await authFetch(`${MATCH_ENGINE_URL}${path}`, init);
  if (!response.ok) throw new TournamentRequestError(`Couldn't ${what}: HTTP ${response.status}`, response.status);
  return response;
}

const asJson = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const tournamentUrl = (tournamentId: string) => `/tournaments/${encodeURIComponent(tournamentId)}`;
const cursorQuery = (cursor: string | null) => (cursor === null ? "" : `cursor=${encodeURIComponent(cursor)}`);

/** Makes the draw and stores the tournament. */
export async function createTournament(request: CreateTournamentRequest): Promise<Tournament> {
  const response = await send("/tournaments", asJson("POST", request), "make the draw");
  return readTournament(await response.json());
}

export async function fetchTournament(tournamentId: string): Promise<Tournament> {
  const response = await send(tournamentUrl(tournamentId), {}, "load the tournament");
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

/** Corrects the name of the player on `line` of the draw, made from `version` of the tournament. */
export async function renamePlayer(tournamentId: string, line: number, name: string, version: number): Promise<Tournament> {
  const response = await send(
    `${tournamentUrl(tournamentId)}/players/${line}`,
    asJson("PUT", { name, expectedVersion: version }),
    "rename the player",
  );
  return readTournament(await response.json());
}

export async function deleteTournament(tournamentId: string): Promise<void> {
  await send(tournamentUrl(tournamentId), { method: "DELETE" }, "delete the tournament");
}

/** Every tournament, newest first: the first page, or the one after `cursor`. */
export async function fetchTournaments(cursor: string | null): Promise<TournamentPage> {
  const query = cursorQuery(cursor);
  const response = await send(`/tournaments${query && `?${query}`}`, {}, "load the tournaments");
  return readTournamentPage(await response.json());
}

/** Tournaments whose name contains `query`: the first page, or the one after `cursor`. */
export async function searchTournaments(query: string, cursor: string | null): Promise<TournamentPage> {
  const params = [`q=${encodeURIComponent(query)}`, cursorQuery(cursor)].filter(Boolean).join("&");
  const response = await send(`/tournaments?${params}`, {}, "search the tournaments");
  return readTournamentPage(await response.json());
}

/** A venue's tournaments, newest first: the first page, or the one after `cursor`. */
export async function fetchVenueTournaments(venueKey: string, cursor: string | null): Promise<TournamentPage> {
  const query = cursorQuery(cursor);
  const response = await send(
    `/venues/${encodeURIComponent(venueKey)}/tournaments${query && `?${query}`}`,
    {},
    "load the venue's tournaments",
  );
  return readTournamentPage(await response.json());
}

export async function fetchVenues(): Promise<Venue[]> {
  const response = await send("/venues", {}, "load the venues");
  return readVenues(await response.json());
}
