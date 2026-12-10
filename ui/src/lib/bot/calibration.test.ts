import { describe, expect, it } from "vitest";
import { BOT_LEVELS, skillFor } from "./levels";
import { mulberry32 } from "./rng";
import { simulateLegs } from "./simulate";

/*
 * Whether each bot level plays as advertised (spec: play-against-bot). Statistical and slow, so in a file of its own:
 * the mutation tests (vitest.mutation.config.ts) leave it out, as it covers all of bot/strategy.ts and would rerun for
 * every mutant there. strategy.ts's own tests in bot.test.ts are what catch those.
 */
describe("levels", () => {
  // 15,000 simulated legs: under a second normally, but coverage instrumentation makes it several times slower, and on a
  // CI runner that took it past Vitest's 5-second default. Fewer legs would make the tolerances below unreliable.
  it("each level's match average and checkout rate are close to its targets, and harder levels average more", { timeout: 60_000 }, () => {
    let previous = { average: 0 };
    for (const level of BOT_LEVELS) {
      const skill = skillFor(level.level);
      // Against an opponent of the same level, as calibrated.
      const stats = simulateLegs(1500, 501, skill, mulberry32(level.level), skill);
      expect(Math.abs(stats.average - level.targetAverage)).toBeLessThan(3);
      expect(Math.abs(stats.checkoutRate - level.targetCheckout)).toBeLessThan(0.03);
      expect(stats.average).toBeGreaterThan(previous.average);
      previous = stats;
    }
  });

});
