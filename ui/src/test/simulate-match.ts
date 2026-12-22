import { skillFor, throwVisit } from "@/lib/bot";
import { mulberry32 } from "@/lib/bot/rng";
import { type DoublesRange, botDartsAtDouble, dartsAtDoubleRange, type DoublesVisit } from "@/lib/doubles";
import { editVisit } from "@/lib/score-edit";
import type { MatchData } from "@/lib/types";
import { applyVisit, checkoutDartCounts, hasWonMatch, stateKey, type VisitOutcome, type VisitPlayer } from "@/lib/visit";

/**
 * A whole match as the UI plays it: two bots of random levels, a random starting score and length from the setup
 * screen's options (`start` makes the match with them), and now and then a marker's correction of an earlier visit
 * (sometimes to the score that was left, making it the leg's checkout). Returns every state the UI could save.
 */
export function simulateMatch(
  seed: number,
  start: (initialScore: number, legs: number) => MatchData,
): { states: MatchData[]; corrections: number; checkoutCorrections: number } {
  const rng = mulberry32(seed);
  const pick = <T,>(options: readonly T[]): T => options[Math.floor(rng() * options.length)]!;
  const initialScore = pick([301, 501, 801, 1001]);
  const levels = { player1: pick([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), player2: pick([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) };
  let match = start(initialScore, pick([1, 3, 5, 7]));
  const states: MatchData[] = [];
  let corrections = 0;
  let checkoutCorrections = 0;
  const result = () => ({ states, corrections, checkoutCorrections });
  /** A marker's answer to "how many darts at a double?": any count the maths allows. */
  const answer = (range: DoublesRange) => range.min + Math.floor(rng() * (range.max - range.min + 1));

  /** As use-game's finalizeWinner, then startNewLeg, once `winner`'s checkout is applied. Returns whether the match is won. */
  const legWon = (won: MatchData, winner: VisitPlayer): boolean => {
    if (hasWonMatch(won, winner)) {
      states.push({ ...won, matchStatus: "COMPLETED" });
      return true;
    }
    states.push(won);
    match = {
      ...won,
      initiatorUserMatchState: { ...won.initiatorUserMatchState, scores: [] },
      challengedUserMatchState: { ...won.challengedUserMatchState, scores: [] },
    };
    return false;
  };

  for (let visits = 0; visits < 5000; visits++) {
    const player: VisitPlayer = match.currentTurnPlayerSubject === "user1_subject" ? "player1" : "player2";
    const left = initialScore - match[stateKey(player)].scores.reduce((sum, visit) => sum + visit.roundScore, 0);
    const visit = throwVisit(left, skillFor(levels[player]), rng);
    // Darts at a double as a bot counts them (use-game's playBotVisit), or as a marker would answer: any count the
    // maths allows for the visit.
    const doublesVisit: DoublesVisit =
      visit.kind === "checkout" ? { kind: "checkout", darts: visit.darts.length } : visit.kind === "bust" ? visit : { kind: "score", score: visit.score };
    const dartsAtDouble = rng() < 0.5 ? botDartsAtDouble(left, visit.darts) : answer(dartsAtDoubleRange(left, doublesVisit));
    const outcome: VisitOutcome =
      visit.kind === "checkout" ? { kind: "checkout", score: visit.score, darts: visit.darts.length, dartsAtDouble }
      : visit.kind === "bust" ? { kind: "bust", dartsAtDouble }
      : { kind: "score", score: visit.score, dartsAtDouble };
    match = applyVisit(match, player, outcome);

    if (outcome.kind === "checkout") {
      if (legWon(match, player)) return result();
      continue;
    }

    const corrected = pick(["player1", "player2"] as const);
    const visitsSoFar = match[stateKey(corrected)].scores;
    if (visitsSoFar.length > 0 && rng() < 0.1) {
      const row = Math.floor(rng() * visitsSoFar.length);
      // Half the time, the score that was left before the visit: a checkout, if it can be finished in one visit.
      const leftBefore = initialScore - visitsSoFar.slice(0, row).reduce((sum, visit) => sum + visit.roundScore, 0);
      const score = rng() < 0.5 && leftBefore <= 180 ? leftBefore : Math.floor(rng() * 181);
      const edit = editVisit(match, corrected, row, score);
      if (edit.ok && "checkout" in edit) {
        // As use-game's handleCheckoutDartsSelected, with the darts and the darts missed chosen in the dialogs.
        checkoutCorrections++;
        const darts = pick(checkoutDartCounts(edit.checkout));
        const dartsAtDouble = answer(dartsAtDoubleRange(edit.checkout, { kind: "checkout", darts }));
        const won = applyVisit(edit.match, corrected, { kind: "checkout", score: edit.checkout, darts, dartsAtDouble });
        if (legWon(won, corrected)) return result();
        continue;
      }
      if (edit.ok && edit.dartsAtDouble.min !== edit.dartsAtDouble.max) {
        const answered = editVisit(match, corrected, row, score, answer(edit.dartsAtDouble));
        if (answered.ok) match = answered.match;
        corrections++;
        states.push(match);
        continue;
      }
      if (edit.ok) {
        match = edit.match;
        corrections++;
      }
    }
    states.push(match);
  }
  throw new Error(`Match ${seed} didn't finish`);
}
