import { authFetch, MATCH_ENGINE_URL } from "@/lib/auth";
import { finish121Request, type Finish121Game } from "@/lib/finish-121";
import { readFinish121HistoryPage } from "@/lib/match-responses";
import type { Finish121HistoryPage } from "@/lib/types";

/** Sends a finished game to match-engine, for the player's history. Throws if it wasn't accepted. */
export async function submitFinish121(game: Finish121Game): Promise<void> {
  const response = await authFetch(`${MATCH_ENGINE_URL}/practice/finish121`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(finish121Request(game)),
  });
  if (!response.ok) throw new Error(`Couldn't save the 121 Finish game: HTTP ${response.status}`);
}

/** A page of the player's finished games, newest first: the first page, or the one after `cursor`. Throws on failure. */
export async function fetchFinish121HistoryPage(cursor: string | null): Promise<Finish121HistoryPage> {
  const query = cursor === null ? "" : `?cursor=${encodeURIComponent(cursor)}`;
  const response = await authFetch(`${MATCH_ENGINE_URL}/practice/finish121/history${query}`);
  if (!response.ok) throw new Error(`Couldn't load the 121 Finish history: HTTP ${response.status}`);
  return readFinish121HistoryPage(await response.json());
}
