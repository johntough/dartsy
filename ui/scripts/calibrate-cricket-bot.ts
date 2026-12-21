/*
 * Finds each cricket bot level's spread by simulation and prints the values for src/lib/bot/cricket-levels.ts, with each
 * level's other figures to sanity-check the feel (spec: cricket, D6).
 *
 *   npm run calibrate:cricket-bot
 *
 * The spread is the one at which the bot's marks per round, against a bot of the same level, is the level's
 * `targetMpr`. Every candidate is tried on the same seeded random numbers, so the figures change smoothly and a
 * bisection converges.
 */
import { it } from "vitest";
import { CRICKET_BOT_LEVELS } from "@/lib/bot/cricket-levels";
import { simulateCricket } from "@/lib/bot/cricket-simulate";
import { SPREAD_Y_RATIO } from "@/lib/bot/levels";
import { mulberry32 } from "@/lib/bot/rng";

const SEARCH_GAMES = 1500;
const REPORT_GAMES = 10000;
const SEED = 2015;

const spread = (sigmaX: number) => ({ x: sigmaX, y: sigmaX * SPREAD_Y_RATIO });
const sameLevel = (sigmaX: number, games: number) => simulateCricket(games, spread(sigmaX), spread(sigmaX), mulberry32(SEED));

/** Bisects for the sigma at which `measure` (falling as sigma grows) equals `target`. */
function solve(measure: (sigmaX: number) => number, target: number): number {
  let low = 0.5;
  let high = 400;
  for (let i = 0; i < 25; i++) {
    const mid = (low + high) / 2;
    if (measure(mid) > target) low = mid;
    else high = mid;
  }
  return Math.round(((low + high) / 2) * 10) / 10;
}

it("calibrates the cricket bot levels", () => {
  const rows: string[] = [];
  const code: string[] = [];
  const sigmas = CRICKET_BOT_LEVELS.map((level) => solve((s) => sameLevel(s, SEARCH_GAMES).mpr, level.targetMpr));
  CRICKET_BOT_LEVELS.forEach((level, index) => {
    const sigmaX = sigmas[index]!;
    const match = sameLevel(sigmaX, REPORT_GAMES);
    const below = index > 0 ? simulateCricket(REPORT_GAMES, spread(sigmaX), spread(sigmas[index - 1]!), mulberry32(SEED)) : undefined;
    rows.push(
      [
        `L${level.level} ${level.label}`.padEnd(10),
        `target ${level.targetMpr.toFixed(1)}`,
        `σx ${sigmaX.toFixed(1).padStart(5)}`,
        `MPR ${match.mpr.toFixed(2)}`,
        `rounds/game ${match.roundsPerGame.toFixed(1).padStart(4)}`,
        `unfinished ${(match.unfinished * 100).toFixed(1)}%`,
        below ? `beats the level below ${(below.winRate * 100).toFixed(0)}%` : "",
      ].join("  "),
    );
    code.push(`{ level: ${level.level}, label: "${level.label}", targetMpr: ${level.targetMpr}, sigmaX: ${sigmaX} },`);
  });
  console.log(`\nσy = ${SPREAD_Y_RATIO} × σx (mm); ${REPORT_GAMES} games per level against the same level\n\n${rows.join("\n")}\n\n${code.join("\n")}\n`);
});
