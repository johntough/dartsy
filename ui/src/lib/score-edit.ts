import type { MatchData, UserMatchState } from "@/lib/types";
import { FIRST_NINE_VISITS, bucket } from "@/lib/visit";

export type EditPlayer = "player1" | "player2";

export type EditResult =
  | { ok: true; match: MatchData }
  | { ok: false; reason: "out-of-range" }
  /** After `darts` darts the player would have `left`: 0 would have won the leg, 1 or less is a bust. */
  | { ok: false; reason: "impossible"; left: number; darts: number };

const stateKey = (player: EditPlayer) => (player === "player1" ? "initiatorUserMatchState" : "challengedUserMatchState");

/**
 * Corrects one visit of the current leg (a marker's mistake): the player's `row`th visit becomes `newScore`.
 * Remaining scores follow from the visits; the match totals (score, 100+/140+/180 counts) are adjusted to match.
 * Refused if the player would then reach 1 or less at any point in the leg, or 0 (the leg would already be won).
 */
export function editVisit(match: MatchData, player: EditPlayer, row: number, newScore: number): EditResult {
  if (!Number.isInteger(newScore) || newScore < 0 || newScore > 180) return { ok: false, reason: "out-of-range" };

  const key = stateKey(player);
  const state = match[key];
  const old = state.scores[row];
  if (old === undefined) throw new Error(`No visit ${row} for ${player}`);

  const scores = state.scores.map((visit, i) => (i === row ? { ...visit, roundScore: newScore } : visit));

  let left = match.initialStartingScore;
  for (let i = 0; i < scores.length; i++) {
    left -= scores[i].roundScore;
    if (left <= 1) return { ok: false, reason: "impossible", left, darts: (i + 1) * 3 };
  }

  const change = newScore - old.roundScore;
  const updated: UserMatchState = { ...state, scores, totalMatchScore: state.totalMatchScore + change };
  // A correction is never a checkout, so the darts stay as they were.
  if (row < FIRST_NINE_VISITS) updated.firstNineScore += change;
  const before = bucket(old.roundScore);
  const after = bucket(newScore);
  if (before) updated[before] -= 1;
  if (after) updated[after] += 1;

  return { ok: true, match: { ...match, [key]: updated } };
}
