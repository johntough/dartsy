import type { MatchData, UserMatchState } from "@/lib/types";

export type EditPlayer = "player1" | "player2";

export type EditResult =
  | { ok: true; match: MatchData }
  | { ok: false; reason: "out-of-range" }
  /** After `darts` darts the player would have `left`: 0 would have won the leg, 1 or less is a bust. */
  | { ok: false; reason: "impossible"; left: number; darts: number };

const stateKey = (player: EditPlayer) => (player === "player1" ? "initiatorUserMatchState" : "challengedUserMatchState");

/** Which of the 100+ / 140+ / 180 counters a visit adds to, as submitScore counts them. */
function bucket(score: number): "oneHundredAndEightyCount" | "oneHundredAndFortyCount" | "oneHundredCount" | null {
  if (score === 180) return "oneHundredAndEightyCount";
  if (score >= 140) return "oneHundredAndFortyCount";
  if (score >= 100) return "oneHundredCount";
  return null;
}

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

  const updated: UserMatchState = { ...state, scores, totalMatchScore: state.totalMatchScore + newScore - old.roundScore };
  const before = bucket(old.roundScore);
  const after = bucket(newScore);
  if (before) updated[before] -= 1;
  if (after) updated[after] += 1;

  return { ok: true, match: { ...match, [key]: updated } };
}
