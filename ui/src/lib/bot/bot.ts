import { type Hit, type Target, aimPoint, isFinishingTarget, scoreAt, targetScore } from "./board";
import { type CricketGame, DARTS_PER_VISIT, MISS, type Standing, hasWon, standingOf, throwDart } from "@/lib/cricket";
import { cricketSpreadFor } from "./cricket-levels";
import { chooseCricketTarget } from "./cricket-strategy";
import { type Spread, sampleLanding } from "./gaussian";
import { type Rng, mulberry32, seedOf } from "./rng";
import { chooseTarget } from "./strategy";

/** One dart: where the bot aimed and what it hit. */
export interface Dart {
  aim: Target;
  hit: Hit;
}

/**
 * A bot's visit, decided dart by dart under the normal rules (double out):
 * - "score": three darts, the leg goes on;
 * - "bust": below 0, left on 1, or reached 0 without a double; the visit scores 0 and ends at the busting dart;
 * - "checkout": finished on a double (or the bull) with `darts.length` darts.
 */
export type BotVisit =
  | { kind: "score"; darts: Dart[]; score: number }
  | { kind: "bust"; darts: Dart[] }
  | { kind: "checkout"; darts: Dart[]; score: number };

/**
 * How accurately a bot throws: one spread for scoring and set-up darts, another for a dart at a double (or the bull)
 * that would finish the leg. Separate, so a level can score like its label and still check out at a realistic rate.
 */
export interface Skill {
  scoring: Spread;
  finishing: Spread;
}

/** The same spread for every dart. */
export const uniformSkill = (spread: Spread): Skill => ({ scoring: spread, finishing: spread });

export function throwVisit(left: number, skill: Skill, rng: Rng = Math.random): BotVisit {
  const darts: Dart[] = [];
  let remaining = left;
  for (let dartsLeft = 3; dartsLeft > 0; dartsLeft--) {
    const aim = chooseTarget(remaining, dartsLeft);
    const finishing = isFinishingTarget(aim) && targetScore(aim) === remaining;
    const hit = scoreAt(sampleLanding(aimPoint(aim), finishing ? skill.finishing : skill.scoring, rng));
    darts.push({ aim, hit });
    remaining -= hit.score;
    if (remaining === 0 && hit.isDouble) return { kind: "checkout", darts, score: left };
    if (remaining < 2) return { kind: "bust", darts };
  }
  return { kind: "score", darts, score: left - remaining };
}

/** The cricket dart a hit is: anything off 15 to 20 and the bull is a miss. */
export function cricketDartOf(hit: Hit): string {
  if (hit.ring === "bull") return "D25";
  if (hit.ring === "outerBull") return "S25";
  if (hit.ring === "miss" || hit.number < 15) return MISS;
  return `${hit.ring === "single" ? "S" : hit.ring === "double" ? "D" : "T"}${hit.number}`;
}

/**
 * A cricket bot's visit (spec: cricket, D4, D5): up to three darts, each aimed by the strategy at the standing it left,
 * stopping at the dart that wins the game.
 */
export function throwCricketVisit(standing: Standing, spread: Spread, rng: Rng = Math.random): string[] {
  const darts: string[] = [];
  let now = standing;
  for (let dart = 0; dart < DARTS_PER_VISIT && !hasWon(now, "bot"); dart++) {
    const aim = chooseCricketTarget(now.bot, now.player);
    const thrown = cricketDartOf(scoreAt(sampleLanding(aimPoint(aim), spread, rng)));
    darts.push(thrown);
    now = throwDart(now, "bot", thrown);
  }
  return darts;
}

/**
 * The bot's next visit in a game, at its level, seeded from the game ID and the visit's number (D7): the same visit
 * every time it's thrown at the same point, after an undo or a refresh.
 */
export function botVisitFor(game: CricketGame): string[] {
  const rng = mulberry32(seedOf(game.gameId, game.visits.length));
  return throwCricketVisit(standingOf(game), cricketSpreadFor(game.botLevel), rng);
}
