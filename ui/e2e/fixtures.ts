import type { BrowserContext, Page, Route } from "@playwright/test";
import { ALICE, FakeMatchEngine } from "../src/test/fake-match-engine";
import { answer as answerFrom, corsHeaders, storeSession as storeSessionIn, test as checked } from "./browser";
import { APP_URL, COGNITO, MATCH_ENGINE_URL } from "./settings";
import { THEME_KEY } from "../src/lib/theme-script";

/*
 * The mocked browser tests' fixtures, on top of the checks every browser test gets (browser.ts):
 * - api: the fake match-engine the hook and component tests use (src/test/fake-match-engine.ts), answering the app's
 *   requests through Playwright's request interception, with the CORS headers the real API Gateway sends.
 * - a signed-in session, as Amplify stores one after a sign-in (test.use({ signedIn: false }) for none).
 * - network: takes the browser offline and back.
 */

export { enter, expect, openHome, openTab, startMatch, winLegAsPlayer1 } from "./browser";

/** Takes the browser offline and back. Requests the tests answer fail while it's offline, as real ones would. */
export interface Network {
  readonly isOffline: boolean;
  setOffline(offline: boolean): Promise<void>;
}

const APP_ORIGIN = new URL(APP_URL).origin;
export const CORS = corsHeaders(APP_ORIGIN);

/** Routes requests to `origin` to `respond`, allowing the app's preflights. */
export const answer = (context: BrowserContext, origin: string, respond: (route: Route) => Promise<void>) =>
  answerFrom(context, origin, APP_ORIGIN, respond);

/** A JWT that Amplify will read: it decodes tokens in the browser, and only the API checks signatures. */
export function jwt(claims: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "RS256", kid: "e2e" })}.${part(claims)}.${Buffer.from("e2e").toString("base64url")}`;
}

const USERNAME = "google_1234567890";
const ISSUER = `https://cognito-idp.${COGNITO.region}.amazonaws.com/${COGNITO.userPoolId}`;

/**
 * Tokens for Alice, as Cognito issues them; the access token expires `expiresIn` seconds from now. In these Cognito
 * groups: Cognito leaves the claim out for none.
 */
export function tokens(expiresIn = 3600, groups: string[] = []) {
  const now = Math.floor(Date.now() / 1000);
  const common = { sub: ALICE.idpSubject, iss: ISSUER, iat: now, auth_time: now, exp: now + expiresIn };
  return {
    accessToken: jwt({
      ...common,
      token_use: "access",
      client_id: COGNITO.clientId,
      username: USERNAME,
      scope: "openid email profile",
      ...(groups.length > 0 && { "cognito:groups": groups }),
    }),
    idToken: jwt({ ...common, token_use: "id", aud: COGNITO.clientId, "cognito:username": USERNAME, email: ALICE.email }),
    refreshToken: "e2e-refresh-token",
  };
}

/** Puts Alice in these Cognito groups, as a token refresh would: from the next page load. */
export async function joinGroups(page: Page, groups: string[]): Promise<void> {
  const key = `CognitoIdentityServiceProvider.${COGNITO.clientId}.${USERNAME}.accessToken`;
  await page.evaluate(([name, token]) => localStorage.setItem(name!, token!), [key, tokens(3600, groups).accessToken]);
}

/** Puts Alice's session (or the given tokens) where Amplify keeps it, before the app loads. */
export const storeSession = (context: BrowserContext, session = tokens()) =>
  storeSessionIn(context, { clientId: COGNITO.clientId, username: USERNAME, ...session });

/** Answers a request with a fetch Response, adding CORS headers for a request from the app. */
async function fulfil(route: Route, response: Response): Promise<void> {
  await route.fulfill({
    status: response.status,
    headers: { ...Object.fromEntries(response.headers), ...CORS },
    body: Buffer.from(await response.arrayBuffer()),
  });
}

export const test = checked.extend<{ signedIn: boolean; dark: boolean; darkMode: void; network: Network; api: FakeMatchEngine }>({
  signedIn: [true, { option: true }],

  /** Whether the device has chosen dark mode, as the Profile's switch keeps it: the iphone-dark project's. */
  dark: [false, { option: true }],
  darkMode: [
    async ({ context, dark }, use) => {
      if (dark) await context.addInitScript((key) => localStorage.setItem(key, "dark"), THEME_KEY);
      await use();
    },
    { auto: true },
  ],

  // Playwright answers intercepted requests even while the browser is offline (context.setOffline), so the routes here
  // check this themselves.
  network: async ({ context }, use) => {
    let isOffline = false;
    await use({
      get isOffline() {
        return isOffline;
      },
      async setOffline(offline) {
        isOffline = offline;
        await context.setOffline(offline);
      },
    });
  },

  api: [
    async ({ context, signedIn, network, cspViolations }, use) => {
      void cspViolations;
      const api = new FakeMatchEngine();
      await answer(context, MATCH_ENGINE_URL, async (route) => {
        if (network.isOffline) return route.abort("internetdisconnected");
        const request = route.request();
        try {
          await fulfil(route, await api.fetch(request.url(), { method: request.method(), headers: request.headers(), body: request.postData() ?? undefined }));
        } catch {
          // A fault the test asked for (api.fail(..., "network")).
          await route.abort("failed");
        }
      });
      if (signedIn) await storeSession(context);
      await use(api);
    },
    { auto: true },
  ],
});


