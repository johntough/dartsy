/*
 * The settings the app is built with for the Playwright tests (playwright.config.ts), and that the tests use to sign in
 * and answer its requests. None of these hosts exist: every request to them is answered by the tests (e2e/fixtures.ts).
 */
export { MATCH_ENGINE_URL } from "../src/test/fake-match-engine";

export const PORT = 3100;
export const APP_URL = `http://localhost:${PORT}/`;

export const COGNITO = {
  region: "eu-west-2",
  userPoolId: "eu-west-2_e2eTest",
  clientId: "e2eclient",
  domain: "auth.dartsy.test",
};
