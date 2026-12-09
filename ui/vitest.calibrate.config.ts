import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Not a test suite: `npm run calibrate:bot` runs the bot calibration (scripts/calibrate-bot.ts) and prints the table.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["scripts/calibrate-bot.ts"],
    testTimeout: 30 * 60 * 1000,
  },
});
