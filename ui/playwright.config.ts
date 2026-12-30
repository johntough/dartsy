import { defineConfig, devices } from "@playwright/test";
import { APP_URL, COGNITO, MATCH_ENGINE_URL, PORT } from "./e2e/settings";

/*
 * Browser tests of the production build (e2e/). match-engine and Cognito are answered by the tests, through Playwright's
 * request interception; nothing leaves the machine. The CSP is enforced, as in production, and every test fails on a
 * CSP violation or a request nothing answered (e2e/browser.ts).
 *
 * The build goes to .next, as `npm run build`'s does, but with the test settings below: run `npm run build` again
 * before `npm start`.
 */
/** The options e2e/fixtures.ts offers, which a project can set. */
type Options = { signedIn: boolean; dark: boolean };

export default defineConfig<Options>({
  testDir: "e2e",
  // Takes pictures of the app rather than testing it: npm run pictures.
  testIgnore: process.env.PICTURES ? [] : ["pictures.spec.ts"],
  // Each test has its own browser context, storage and fake match-engine.
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // No retries: a flaky test should show, not pass on its second go.
  retries: 0,
  // Two workers on a CI runner's two cores; the server and the browsers share them.
  workers: process.env.CI ? 2 : undefined,
  // The longest tests go through a dozen screens: 20 seconds on GitHub's faster machines, and over 30 on its slower ones.
  timeout: process.env.CI ? 90_000 : 30_000,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"], ["html", { open: "on-failure" }]],
  use: {
    baseURL: APP_URL,
    // A click takes milliseconds. Well under a toast's 5 seconds, so a toast over a key fails the test, not slows it.
    actionTimeout: 3_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  // Phones and a tablet, as the app is used: Chromium for Android, WebKit for Safari on iOS and iPadOS.
  projects: [
    { name: "android-phone", use: { ...devices["Pixel 7"] } },
    { name: "iphone", use: { ...devices["iPhone 15"] } },
    { name: "ipad-landscape", use: { ...devices["iPad Pro 11 landscape"] } },
    // Every screen's accessibility again with dark mode on, for its contrast: an iPhone, as the dark colours are the
    // same on every device.
    { name: "iphone-dark", use: { ...devices["iPhone 15"], dark: true }, testMatch: "accessibility.spec.ts" },
  ],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: APP_URL,
    // Locally, reuses a server already running (e.g. from a previous run in UI mode) to skip the build.
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    env: {
      NEXT_PUBLIC_MATCH_ENGINE_URL: MATCH_ENGINE_URL,
      NEXT_PUBLIC_COGNITO_USER_POOL_ID: COGNITO.userPoolId,
      NEXT_PUBLIC_COGNITO_CLIENT_ID: COGNITO.clientId,
      NEXT_PUBLIC_COGNITO_DOMAIN: COGNITO.domain,
      NEXT_PUBLIC_APP_URL: APP_URL,
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
