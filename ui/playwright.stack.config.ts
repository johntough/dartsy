import { defineConfig, devices } from "@playwright/test";
import { STACK } from "./e2e-stack/settings";

/*
 * The full-stack browser tests (e2e-stack/): the app against the whole system in docker compose, started separately
 * (docker-compose.e2e.yaml says how). CI runs them on every push to main, before deploying anything. The device and
 * screen tests are the mocked suite's (playwright.config.ts); one phone is enough here.
 */
export default defineConfig<{ passThroughOrigins: string[] }>({
  testDir: "e2e-stack",
  globalSetup: "./e2e-stack/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.CI ? 2 : undefined,
  outputDir: "test-results/stack",
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report/stack" }]],
  // The real services answer more slowly than the mocked suite's routes, a cold Lambda most of all.
  expect: { timeout: 10_000 },
  use: {
    baseURL: STACK.appUrl,
    // The real match-engine, through the local gateway: not answered by the tests.
    passThroughOrigins: [STACK.matchEngine],
    actionTimeout: 5_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "android-phone", use: { ...devices["Pixel 7"] } }],
});
