import { authFetch, MATCH_ENGINE_URL } from "@/lib/auth";
import { readMatch } from "@/lib/match-responses";
import type { MatchServer } from "@/lib/match-sync";
import type { MatchConfigRequest } from "@/lib/types";

/*
 * Play mode's matches on match-engine: the signed-in user's own (spec: browser-match-state-and-leg-end-saves).
 */

/** Creates a match and returns its ID. Throws if it can't be created. */
export async function createPlayMatch(request: MatchConfigRequest): Promise<string> {
  const response = await authFetch(`${MATCH_ENGINE_URL}/match/local/configure`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  if (response.status === 401) throw new Error("Unauthorized");
  if (!response.ok) throw new Error("Something went wrong.");
  return response.text();
}

export const playMatchServer: MatchServer = {
  /** "rejected" for a 4xx other than 401; "failed" for the network, 401 and 5xx. */
  async save(match) {
    try {
      const response = await authFetch(`${MATCH_ENGINE_URL}/match/local/${match.matchId}/updateState`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(match),
      });
      if (response.ok) return "saved";
      console.error(`Saving match ${match.matchId} failed: ${response.status}`);
      return response.status >= 400 && response.status < 500 && response.status !== 401 ? "rejected" : "failed";
    } catch (error) {
      console.error(`Saving match ${match.matchId} failed`, error);
      return "failed";
    }
  },

  /** "gone" for 403/404 (expired, or not ours); "unavailable" when it couldn't be asked. */
  async fetch(matchId) {
    try {
      const response = await authFetch(`${MATCH_ENGINE_URL}/match/restore/${matchId}`);
      if (response.ok) return { kind: "found", match: readMatch(await response.json()) };
      if (response.status === 403 || response.status === 404) return { kind: "gone" };
      console.error(`Restoring match ${matchId} failed: ${response.status}`);
      return { kind: "unavailable" };
    } catch (error) {
      console.error(`Restoring match ${matchId} failed`, error);
      return { kind: "unavailable" };
    }
  },
};
