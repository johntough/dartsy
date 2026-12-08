import { isFinishingTarget, targetScore } from "./board";
import { type Skill, throwVisit } from "./bot";
import type { Rng } from "./rng";

export interface SimulationStats {
  legs: number;
  /** The bot's darts, counted as the app counts them: a bust is 3 darts scoring 0; a checkout is the darts it took. */
  darts: number;
  score: number;
  /** 3-dart average, as the match stats screen shows it. */
  average: number;
  dartsPerLeg: number;
  /** Per leg. */
  oneEighties: number;
  oneFortyPlus: number;
  tonPlus: number;
  busts: number;
  /** Darts thrown at a double (or the bull) that would have finished the leg. */
  checkoutAttempts: number;
  /** Fraction of those that hit. */
  checkoutRate: number;
}

/**
 * Plays `legs` legs from `startingScore` and returns the bot's figures as the match stats would show them. With an
 * `opponent`, each leg ends when either player checks out (they take turns to throw first), as in a real match; with
 * none, the bot plays every leg to the finish alone.
 */
export function simulateLegs(legs: number, startingScore: number, skill: Skill, rng: Rng, opponent?: Skill): SimulationStats {
  let darts = 0, score = 0, oneEighties = 0, oneFortyPlus = 0, tonPlus = 0, busts = 0, attempts = 0, finishes = 0;

  for (let leg = 0; leg < legs; leg++) {
    let left = startingScore;
    let opponentLeft = startingScore;
    let botToThrow = !opponent || leg % 2 === 0;
    // A guard against a spread so wide it never finishes.
    for (let visit = 0; left > 0 && opponentLeft > 0 && visit < 4000; visit++, botToThrow = !opponent || !botToThrow) {
      if (!botToThrow) {
        const reply = throwVisit(opponentLeft, opponent!, rng);
        if (reply.kind !== "bust") opponentLeft -= reply.score;
        continue;
      }

      const result = throwVisit(left, skill, rng);
      let remaining = left;
      for (const dart of result.darts) {
        if (isFinishingTarget(dart.aim) && targetScore(dart.aim) === remaining) attempts++;
        remaining -= dart.hit.score;
      }

      if (result.kind === "bust") {
        darts += 3;
        busts++;
        continue;
      }
      darts += result.kind === "checkout" ? result.darts.length : 3;
      score += result.score;
      left -= result.score;
      if (result.kind === "checkout") finishes++;
      if (result.score === 180) oneEighties++;
      else if (result.score >= 140) oneFortyPlus++;
      else if (result.score >= 100) tonPlus++;
    }
  }

  return {
    legs,
    darts,
    score,
    average: darts > 0 ? (score / darts) * 3 : 0,
    dartsPerLeg: darts / legs,
    oneEighties: oneEighties / legs,
    oneFortyPlus: oneFortyPlus / legs,
    tonPlus: tonPlus / legs,
    busts: busts / legs,
    checkoutAttempts: attempts,
    checkoutRate: attempts > 0 ? finishes / attempts : 0,
  };
}
