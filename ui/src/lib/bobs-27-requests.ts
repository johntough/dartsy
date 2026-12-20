import { authFetch, MATCH_ENGINE_URL } from "@/lib/auth";
import { bobs27Request, type Bobs27Game } from "@/lib/bobs-27";
import { readBobs27HistoryPage } from "@/lib/match-responses";
import type { Bobs27HistoryPage } from "@/lib/types";

/** Sends a finished game to match-engine, for the player's history. Throws if it wasn't accepted. */
export async function submitBobs27(game: Bobs27Game): Promise<void> {
  const response = await authFetch(`${MATCH_ENGINE_URL}/practice/bobs27`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(bobs27Request(game)),
  });
  if (!response.ok) throw new Error(`Couldn't save the Bob's 27 game: HTTP ${response.status}`);
}

/** A page of the player's finished games, newest first: the first page, or the one after `cursor`. Throws on failure. */
export async function fetchBobs27HistoryPage(cursor: string | null): Promise<Bobs27HistoryPage> {
  const query = cursor === null ? "" : `?cursor=${encodeURIComponent(cursor)}`;
  const response = await authFetch(`${MATCH_ENGINE_URL}/practice/bobs27/history${query}`);
  if (!response.ok) throw new Error(`Couldn't load the Bob's 27 history: HTTP ${response.status}`);
  return readBobs27HistoryPage(await response.json());
}
