import { defineConfig } from "vitest/config";
import base from "./vitest.config";

/*
 * The unit tests of src/lib, for Stryker (stryker.config.json): its Vitest runner can't pick a project, and the hook and
 * component tests are too slow to run per mutant. Leaves out the contract tests (*.contract.test.ts): they import
 * match-engine, which Stryker's sandbox (a copy of ui alone) doesn't have; match-requests.test.ts and
 * match-responses.test.ts cover the same code without it. And
 * the bot calibration (bot/calibration.test.ts): statistical and slow, and it would rerun for every mutant in
 * bot/strategy.ts.
 */
export default defineConfig({
  resolve: base.resolve,
  test: {
    environment: "node",
    include: ["src/lib/**/*.test.ts"],
    exclude: ["src/lib/**/*.contract.test.ts", "src/lib/bot/calibration.test.ts"],
  },
});
