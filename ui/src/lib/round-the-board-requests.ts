import { authFetch, MATCH_ENGINE_URL } from "@/lib/auth";
import { readRoundTheBoardHistoryPage } from "@/lib/match-responses";
import { roundTheBoardRequest, type RoundTheBoardGame } from "@/lib/round-the-board";
import type { RoundTheBoardHistoryPage } from "@/lib/types";

/** Sends a finished game to match-engine, for the player's history. Throws if it wasn't accepted. */
export async function submitRoundTheBoard(game: RoundTheBoardGame): Promise<void> {
  const response = await authFetch(`${MATCH_ENGINE_URL}/practice/roundTheBoard`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(roundTheBoardRequest(game)),
  });
  if (!response.ok) throw new Error(`Couldn't save the Round the Board game: HTTP ${response.status}`);
}

/** A page of the player's finished games, newest first: the first page, or the one after `cursor`. Throws on failure. */
export async function fetchRoundTheBoardHistoryPage(cursor: string | null): Promise<RoundTheBoardHistoryPage> {
  const query = cursor === null ? "" : `?cursor=${encodeURIComponent(cursor)}`;
  const response = await authFetch(`${MATCH_ENGINE_URL}/practice/roundTheBoard/history${query}`);
  if (!response.ok) throw new Error(`Couldn't load the Round the Board history: HTTP ${response.status}`);
  return readRoundTheBoardHistoryPage(await response.json());
}
