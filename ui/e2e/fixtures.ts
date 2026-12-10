import { test as base, expect, type BrowserContext, type Page, type Route } from "@playwright/test";
import { ALICE, FakeMatchEngine } from "../src/test/fake-match-engine";
import { APP_URL, COGNITO, MATCH_ENGINE_URL } from "./settings";

/*
 * What every test gets:
 * - api: the fake match-engine the hook and component tests use (src/test/fake-match-engine.ts), answering the app's
 *   requests through Playwright's request interception, with the CORS headers the real API Gateway sends.
 * - a signed-in session, as Amplify stores one after a sign-in (test.use({ signedIn: false }) for none).
 * - Google Fonts answered by a stand-in stylesheet, so the tests need no network.
 * And two checks, after every test:
 * - no CSP violations: the app is built with CSP_MODE=enforce (playwright.config.ts), so a violation is something the
 *   browser blocked. The browser checks the CSP before interception, so a blocked request never reaches a route here.
 * - no request nothing answered: everything outside the app goes to a route, or is refused and fails the test.
 */

export interface CspViolation {
  directive: string;
  blocked: string;
  source: string;
}

/** Takes the browser offline and back. Requests the tests answer fail while it's offline, as real ones would. */
export interface Network {
  readonly isOffline: boolean;
  setOffline(offline: boolean): Promise<void>;
}

type Fixtures = {
  signedIn: boolean;
  network: Network;
  api: FakeMatchEngine;
  cspViolations: CspViolation[];
  unansweredRequests: string[];
};

const APP_ORIGIN = new URL(APP_URL).origin;
export const CORS = {
  "access-control-allow-origin": APP_ORIGIN,
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
};

/** A JWT that Amplify will read: it decodes tokens in the browser, and only the API checks signatures. */
export function jwt(claims: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "RS256", kid: "e2e" })}.${part(claims)}.${Buffer.from("e2e").toString("base64url")}`;
}

const USERNAME = "google_1234567890";
const ISSUER = `https://cognito-idp.${COGNITO.region}.amazonaws.com/${COGNITO.userPoolId}`;

/** Tokens for Alice, as Cognito issues them; the access token expires `expiresIn` seconds from now. */
export function tokens(expiresIn = 3600) {
  const now = Math.floor(Date.now() / 1000);
  const common = { sub: ALICE.idpSubject, iss: ISSUER, iat: now, auth_time: now, exp: now + expiresIn };
  return {
    accessToken: jwt({ ...common, token_use: "access", client_id: COGNITO.clientId, username: USERNAME, scope: "openid email profile" }),
    idToken: jwt({ ...common, token_use: "id", aud: COGNITO.clientId, "cognito:username": USERNAME, email: ALICE.email }),
    refreshToken: "e2e-refresh-token",
  };
}

/** Puts a session in localStorage before the app loads, where Amplify keeps the one a sign-in leaves. */
export async function storeSession(context: BrowserContext, session = tokens()): Promise<void> {
  const prefix = `CognitoIdentityServiceProvider.${COGNITO.clientId}`;
  const items = {
    [`${prefix}.LastAuthUser`]: USERNAME,
    [`${prefix}.${USERNAME}.accessToken`]: session.accessToken,
    [`${prefix}.${USERNAME}.idToken`]: session.idToken,
    [`${prefix}.${USERNAME}.refreshToken`]: session.refreshToken,
    [`${prefix}.${USERNAME}.clockDrift`]: "0",
  };
  // On every page load, so only when there's no session yet: a test's sign-out or a refreshed token stays.
  await context.addInitScript((entries) => {
    if (localStorage.getItem(Object.keys(entries)[0]) !== null) return;
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, items);
}

/** Answers a request with a fetch Response, adding CORS headers for a request from the app. */
async function fulfil(route: Route, response: Response): Promise<void> {
  await route.fulfill({
    status: response.status,
    headers: { ...Object.fromEntries(response.headers), ...CORS },
    body: Buffer.from(await response.arrayBuffer()),
  });
}

/** Routes requests to `origin` to `answer`; preflights are allowed, as API Gateway's CORS settings allow them. */
export async function answer(context: BrowserContext, origin: string, answer: (route: Route) => Promise<void>) {
  await context.route(`${origin}/**`, (route) =>
    route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS }) : answer(route),
  );
}

export const test = base.extend<Fixtures>({
  signedIn: [true, { option: true }],

  // Registered first: Playwright tries the most recently added route first, so this only gets what nothing else takes.
  unansweredRequests: [
    async ({ context }, use) => {
      const unanswered: string[] = [];
      await context.route(
        (url) => url.origin !== APP_ORIGIN,
        (route) => {
          unanswered.push(`${route.request().method()} ${route.request().url()}`);
          return route.abort("blockedbyclient");
        },
      );
      await use(unanswered);
      expect(unanswered, "requests nothing answered").toEqual([]);
    },
    { auto: true },
  ],

  cspViolations: [
    async ({ context, unansweredRequests }, use) => {
      void unansweredRequests;
      const violations: CspViolation[] = [];
      await context.exposeFunction("__reportCspViolation", (violation: CspViolation) => violations.push(violation));
      await context.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          const report = (window as unknown as { __reportCspViolation(v: unknown): void }).__reportCspViolation;
          report({
            directive: event.effectiveDirective,
            blocked: event.blockedURI,
            source: `${event.sourceFile}:${event.lineNumber}`,
          });
        });
      });
      // A backstop for violations the event misses (e.g. before the listener is added): the browser logs each one.
      context.on("console", (message) => {
        if (/Content[- ]Security[- ]Policy/i.test(message.text())) {
          violations.push({ directive: "(console)", blocked: message.text(), source: message.location().url });
        }
      });
      // Google Fonts: a stand-in stylesheet whose font is from fonts.gstatic.com, as the real one's is.
      await answer(context, "https://fonts.googleapis.com", (route) =>
        route.fulfill({
          contentType: "text/css",
          body: "@font-face { font-family: 'Inter'; src: url(https://fonts.gstatic.com/s/inter/e2e.woff2) format('woff2'); }",
        }),
      );
      await answer(context, "https://fonts.gstatic.com", (route) => route.fulfill({ status: 404, headers: CORS }));
      await use(violations);
      expect(violations, "CSP violations").toEqual([]);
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
          await fulfil(route, await api.fetch(request.url(), { method: request.method(), body: request.postData() ?? undefined }));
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

export { expect };

/** The home screen, signed in. */
export async function openHome(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Start New Game" })).toBeVisible();
}

/** Sets up a match from the home screen: best of 1 leg unless `legs` says otherwise. */
export async function startMatch(
  page: Page,
  opponent: "Play Against Bot" | "Local 2 Player Game",
  { startingScore = "301", legs = 1 } = {},
) {
  await page.getByRole("button", { name: "Start New Game" }).click();
  await page.getByRole("button", { name: opponent }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("tab", { name: startingScore }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("slider").focus();
  await page.keyboard.press("Home");
  // The slider goes up in odd numbers: 1, 3, 5...
  for (let best = 1; best < legs; best += 2) await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Start Game" }).click();
  await expect(page.getByRole("button", { name: "Enter score" })).toBeVisible();
}

/** Types a score on the keypad and enters it. */
export async function enter(page: Page, score: number): Promise<void> {
  for (const digit of String(score)) await page.getByRole("button", { name: digit, exact: true }).click();
  await page.getByRole("button", { name: "Enter score" }).click();
}
