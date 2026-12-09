/*
 * Finds each bot level's two spreads by simulation and prints the table for src/lib/bot/levels.ts, with each level's
 * other figures to sanity-check the feel.
 *
 *   npm run calibrate:bot
 *
 * 1. Finishing spread: the darts at a finishing double hit `targetCheckout` of the time (measured on D16; every double
 *    is the same shape, and bull finishes are rare).
 * 2. Scoring spread: with that finishing spread, the bot's match average against an opponent of the same level is
 *    `targetAverage`. That's the figure a player sees: a leg stops as soon as either player checks out.
 *
 * Every candidate is tried on the same seeded random numbers, so the figures change smoothly and a bisection converges.
 */
import { it } from "vitest";
import { aimPoint, scoreAt } from "@/lib/bot/board";
import type { Skill } from "@/lib/bot/bot";
import { sampleLanding } from "@/lib/bot/gaussian";
import { BOT_LEVELS, SPREAD_Y_RATIO } from "@/lib/bot/levels";
import { mulberry32 } from "@/lib/bot/rng";
import { simulateLegs } from "@/lib/bot/simulate";

const SEARCH_LEGS = 3000;
const REPORT_LEGS = 20000;
const DOUBLE_SAMPLES = 200_000;
const SEED = 501;

const spread = (sigmaX: number) => ({ x: sigmaX, y: sigmaX * SPREAD_Y_RATIO });

function doubleHitRate(sigmaX: number): number {
  const rng = mulberry32(SEED);
  const aim = aimPoint({ ring: "double", number: 16 });
  let hits = 0;
  for (let i = 0; i < DOUBLE_SAMPLES; i++) if (scoreAt(sampleLanding(aim, spread(sigmaX), rng)).label === "D16") hits++;
  return hits / DOUBLE_SAMPLES;
}

const matchStats = (skill: Skill, legs: number) => simulateLegs(legs, 501, skill, mulberry32(SEED), skill);

/** Bisects for the sigma at which `measure` (falling as sigma grows) equals `target`. */
function solve(measure: (sigmaX: number) => number, target: number): number {
  let low = 0.5;
  let high = 400;
  for (let i = 0; i < 30; i++) {
    const mid = (low + high) / 2;
    if (measure(mid) > target) low = mid;
    else high = mid;
  }
  return Math.round(((low + high) / 2) * 10) / 10;
}

it("calibrates the bot levels", () => {
  const rows: string[] = [];
  const code: string[] = [];
  for (const level of BOT_LEVELS) {
    const finishingSigmaX = solve(doubleHitRate, level.targetCheckout);
    const sigmaX = solve((s) => matchStats({ scoring: spread(s), finishing: spread(finishingSigmaX) }, SEARCH_LEGS).average, level.targetAverage);
    const skill = { scoring: spread(sigmaX), finishing: spread(finishingSigmaX) };
    const match = matchStats(skill, REPORT_LEGS);
    const alone = simulateLegs(REPORT_LEGS, 501, skill, mulberry32(SEED));
    rows.push(
      [
        `L${level.level}`.padEnd(4),
        `target ${String(level.targetAverage).padStart(3)} / ${(level.targetCheckout * 100).toFixed(0)}%`,
        `σx ${sigmaX.toFixed(1).padStart(5)}`,
        `finishing σx ${finishingSigmaX.toFixed(1).padStart(5)}`,
        `match avg ${match.average.toFixed(1).padStart(5)}`,
        `alone avg ${alone.average.toFixed(1).padStart(5)}`,
        `darts/leg alone ${alone.dartsPerLeg.toFixed(1).padStart(5)}`,
        `checkout ${(alone.checkoutRate * 100).toFixed(1).padStart(4)}%`,
        `180s/leg ${alone.oneEighties.toFixed(2)}`,
        `busts/leg ${alone.busts.toFixed(2)}`,
      ].join("  "),
    );
    code.push(`sigmaX: ${sigmaX}, finishingSigmaX: ${finishingSigmaX}`);
  }
  console.log(`\nσy = ${SPREAD_Y_RATIO} × σx (mm); ${REPORT_LEGS} legs of 501 per level\n\n${rows.join("\n")}\n\n${code.join("\n")}\n`);
});
