import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Not a test suite: `npm run calibrate:bot` runs a bot calibration (scripts/calibrate-bot.ts, or scripts/calibrate-cricket-bot.ts for cricket) and prints the table.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["scripts/calibrate-*.ts"],
    testTimeout: 30 * 60 * 1000,
  },
});
