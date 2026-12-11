import { type DoublesRange, clampToRange, storedVisitRange } from "@/lib/doubles";
import type { MatchData, UserMatchState } from "@/lib/types";
import { FIRST_NINE_VISITS, bucket, judgeEntry } from "@/lib/visit";

export type EditPlayer = "player1" | "player2";

export type EditResult =
  /**
   * `dartsAtDouble` is what the corrected visit could have had at a double with its new score (spec:
   * checkout-percentage, D9): ask for it when it's more than one count, and correct the visit again with the answer.
   */
  | { ok: true; match: MatchData; dartsAtDouble: DoublesRange }
  /**
   * The visit was really the leg's checkout, of `checkout`: `match` is the leg as it stood before that visit (it and
   * every later visit of both players taken away). Apply the checkout to it once the darts used are known.
   */
  | { ok: true; checkout: number; match: MatchData }
  | { ok: false; reason: "out-of-range" }
  /** After `darts` darts the player would have `left`: 0 would have won the leg, 1 or less is a bust. */
  | { ok: false; reason: "impossible"; left: number; darts: number };

const stateKey = (player: EditPlayer) => (player === "player1" ? "initiatorUserMatchState" : "challengedUserMatchState");

/**
 * Corrects one visit of the current leg (a marker's mistake): the player's `row`th visit becomes `newScore`.
 * Remaining scores follow from the visits; the match totals (score, 100+/140+/180 counts) are adjusted to match.
 * A score that reaches 0 with the visit being corrected, from a score that can be finished in one visit, makes it the
 * leg's checkout (see EditResult). Otherwise refused if the player would then reach 1 or less at any point in the leg,
 * or 0 (the leg would already have been won, by a visit entered as a score).
 *
 * Darts at a double (D9): the corrected visit gets `dartsAtDouble` if given, and otherwise keeps its count moved into
 * what its new score allows. The player's later visits, whose score left has changed, are moved into what theirs allow,
 * without asking. The match total follows.
 */
export function editVisit(
  match: MatchData,
  player: EditPlayer,
  row: number,
  newScore: number,
  dartsAtDouble?: number,
): EditResult {
  if (!Number.isInteger(newScore) || newScore < 0 || newScore > 180) return { ok: false, reason: "out-of-range" };

  const key = stateKey(player);
  const state = match[key];
  const old = state.scores[row];
  if (old === undefined) throw new Error(`No visit ${row} for ${player}`);

  const scores = state.scores.map((visit, i) => (i === row ? { ...visit, roundScore: newScore } : visit));

  let left = match.initialStartingScore;
  let correctedRange: DoublesRange = { min: 0, max: 0 };
  for (let i = 0; i < scores.length; i++) {
    if (i === row && judgeEntry(left, newScore) === "checkout") {
      return { ok: true, checkout: newScore, match: rewind(match, player, row) };
    }
    if (i >= row) {
      const range = storedVisitRange(left, scores[i].roundScore);
      const count = i === row && dartsAtDouble !== undefined ? dartsAtDouble : scores[i].dartsAtDouble;
      scores[i] = { ...scores[i], dartsAtDouble: clampToRange(count, range) };
      if (i === row) correctedRange = range;
    }
    left -= scores[i].roundScore;
    if (left <= 1) return { ok: false, reason: "impossible", left, darts: (i + 1) * 3 };
  }

  const change = newScore - old.roundScore;
  const atDoubleChange = scores.reduce((sum, visit, i) => sum + visit.dartsAtDouble - state.scores[i].dartsAtDouble, 0);
  const updated: UserMatchState = {
    ...state,
    scores,
    totalMatchScore: state.totalMatchScore + change,
    dartsAtDouble: state.dartsAtDouble + atDoubleChange,
  };
  // Not a checkout (that is returned above), so the darts stay as they were.
  if (row < FIRST_NINE_VISITS) updated.firstNineScore += change;
  const before = bucket(old.roundScore);
  const after = bucket(newScore);
  if (before) updated[before] -= 1;
  if (after) updated[after] += 1;

  return { ok: true, match: { ...match, [key]: updated }, dartsAtDouble: correctedRange };
}

/**
 * The state with its visits from `from` on taken away, and their score, darts, darts at a double and 100+/140+/180
 * counts with them.
 */
function withoutVisitsFrom(state: UserMatchState, from: number): UserMatchState {
  const kept: UserMatchState = { ...state, scores: state.scores.slice(0, from) };
  state.scores.slice(from).forEach((visit, i) => {
    kept.totalMatchScore -= visit.roundScore;
    kept.totalMatchDartsThrown -= 3;
    kept.dartsAtDouble -= visit.dartsAtDouble;
    if (from + i < FIRST_NINE_VISITS) {
      kept.firstNineScore -= visit.roundScore;
      kept.firstNineDartsThrown -= 3;
    }
    const counter = bucket(visit.roundScore);
    if (counter) kept[counter] -= 1;
  });
  return kept;
}

/**
 * The leg as it stood just before `player`'s `row`th visit: that visit, the player's later ones and the opponent's
 * thrown after it are taken away, and it's the player's turn. Visits alternate from the leg's starter, so the
 * opponent's first `row` visits came before it, or `row + 1` if the opponent started.
 */
function rewind(match: MatchData, player: EditPlayer, row: number): MatchData {
  const opponent: EditPlayer = player === "player1" ? "player2" : "player1";
  const subject = player === "player1" ? "user1_subject" : "user2_subject";
  const opponentVisitsBefore = match.currentLegStarterPlayerSubject === subject ? row : row + 1;
  return {
    ...match,
    [stateKey(player)]: withoutVisitsFrom(match[stateKey(player)], row),
    [stateKey(opponent)]: withoutVisitsFrom(match[stateKey(opponent)], opponentVisitsBefore),
    currentTurnPlayerSubject: subject,
  };
}
