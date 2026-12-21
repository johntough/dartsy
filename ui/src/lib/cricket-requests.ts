import { authFetch, MATCH_ENGINE_URL } from "@/lib/auth";
import { cricketRequest, type CricketGame } from "@/lib/cricket";
import { readCricketHistoryPage } from "@/lib/match-responses";
import type { CricketHistoryPage } from "@/lib/types";

/** Sends a finished game to match-engine, for the player's history. Throws if it wasn't accepted. */
export async function submitCricket(game: CricketGame): Promise<void> {
  const response = await authFetch(`${MATCH_ENGINE_URL}/practice/cricket`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cricketRequest(game)),
  });
  if (!response.ok) throw new Error(`Couldn't save the Cricket game: HTTP ${response.status}`);
}

/** A page of the player's finished games, newest first: the first page, or the one after `cursor`. Throws on failure. */
export async function fetchCricketHistoryPage(cursor: string | null): Promise<CricketHistoryPage> {
  const query = cursor === null ? "" : `?cursor=${encodeURIComponent(cursor)}`;
  const response = await authFetch(`${MATCH_ENGINE_URL}/practice/cricket/history${query}`);
  if (!response.ok) throw new Error(`Couldn't load the Cricket history: HTTP ${response.status}`);
  return readCricketHistoryPage(await response.json());
}
