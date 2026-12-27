import { test as base, expect, type BrowserContext, type Page, type Route } from "@playwright/test";

/*
 * What both browser test suites share: the mocked one (e2e/, playwright.config.ts) and the full-stack one
 * (e2e-stack/, playwright.stack.config.ts). Every test gets Google Fonts answered by a stand-in stylesheet, so the
 * tests need no network, and two checks after it:
 * - no CSP violations: the CSP is enforced (src/proxy.ts), so a violation is something the browser blocked. The
 *   browser checks the CSP before interception, so a blocked request never reaches a route here.
 * - no request nothing answered: a request outside the app (and passThroughOrigins) goes to a route, or is refused and
 *   fails the test.
 */

export interface CspViolation {
  directive: string;
  blocked: string;
  source: string;
}

type BrowserFixtures = {
  /** Origins, besides the app's, whose requests go to the network rather than to a route (the real match-engine). */
  passThroughOrigins: string[];
  cspViolations: CspViolation[];
  unansweredRequests: string[];
};

/** The CORS headers API Gateway sends to the app. */
export function corsHeaders(appOrigin: string) {
  return {
    "access-control-allow-origin": appOrigin,
    "access-control-allow-headers": "authorization, content-type",
    "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
  };
}

/** Routes requests to `origin` to `answer`; preflights from the app are allowed, as API Gateway's CORS settings allow. */
export async function answer(
  context: BrowserContext,
  origin: string,
  appOrigin: string,
  answer: (route: Route) => Promise<void>,
) {
  await context.route(`${origin}/**`, (route) =>
    route.request().method() === "OPTIONS"
      ? route.fulfill({ status: 204, headers: corsHeaders(appOrigin) })
      : answer(route),
  );
}

/** A session as Amplify stores one after a sign-in. */
export interface Session {
  clientId: string;
  username: string;
  accessToken: string;
  idToken: string;
  refreshToken: string;
}

/** Puts a session in localStorage before the app loads, where Amplify keeps the one a sign-in leaves. */
export async function storeSession(context: BrowserContext, session: Session): Promise<void> {
  const prefix = `CognitoIdentityServiceProvider.${session.clientId}`;
  const user = `${prefix}.${session.username}`;
  const items = {
    [`${prefix}.LastAuthUser`]: session.username,
    [`${user}.accessToken`]: session.accessToken,
    [`${user}.idToken`]: session.idToken,
    [`${user}.refreshToken`]: session.refreshToken,
    [`${user}.clockDrift`]: "0",
  };
  // On every page load, so only when there's no session yet: a test's sign-out or a refreshed token stays.
  await context.addInitScript((entries) => {
    if (localStorage.getItem(Object.keys(entries)[0]) !== null) return;
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, items);
}

export const test = base.extend<BrowserFixtures>({
  passThroughOrigins: [[], { option: true }],

  // Registered first: Playwright tries the most recently added route first, so this only gets what nothing else takes.
  unansweredRequests: [
    async ({ context, baseURL, passThroughOrigins }, use) => {
      const allowed = new Set([new URL(baseURL!).origin, ...passThroughOrigins]);
      const unanswered: string[] = [];
      await context.route(
        (url) => !allowed.has(url.origin),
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
    async ({ context, baseURL, unansweredRequests }, use) => {
      void unansweredRequests;
      const appOrigin = new URL(baseURL!).origin;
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
      await answer(context, "https://fonts.googleapis.com", appOrigin, (route) =>
        route.fulfill({
          contentType: "text/css",
          body: "@font-face { font-family: 'Inter'; src: url(https://fonts.gstatic.com/s/inter/e2e.woff2) format('woff2'); }",
        }),
      );
      await answer(context, "https://fonts.gstatic.com", appOrigin, (route) =>
        route.fulfill({ status: 404, headers: corsHeaders(appOrigin) }),
      );
      await use(violations);
      expect(violations, "CSP violations").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Play, the home screen, signed in. */
export async function openHome(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "New Match" })).toBeVisible();
}

/** Taps a tab in the bottom bar. */
export async function openTab(page: Page, name: "Play" | "Practice" | "Tournaments" | "Leagues" | "Stats"): Promise<void> {
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name }).click();
  await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
}

/**
 * Sets up a match from Play: best of 1 leg unless `legs` says otherwise. `player2`, for a local match, is
 * typed on the keyboard and Enter goes on to the next step; without it player 2 keeps the default name.
 */
export async function startMatch(
  page: Page,
  opponent: "The bot" | "Someone here",
  { startingScore = "301", legs = 1, player2 }: { startingScore?: string; legs?: number; player2?: string } = {},
) {
  await page.getByRole("button", { name: "New Match" }).click();
  await page.getByRole("button", { name: opponent }).click();
  if (player2 === undefined) {
    await page.getByRole("button", { name: "Next" }).click();
  } else {
    const name = page.getByRole("textbox", { name: "Player 2" });
    await name.clear();
    await name.pressSequentially(player2);
    await name.press("Enter");
  }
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

/** Plays a 301 leg with player 1 winning: 180, (60), 121 checked out in 3 darts. */
export async function winLegAsPlayer1(page: Page): Promise<void> {
  await enter(page, 180);
  await enter(page, 60);
  await enter(page, 121);
  await page.getByRole("alertdialog", { name: "Checkout Successful!" }).getByRole("button", { name: "3 Darts" }).click();
}

/** The tournament wizard's first step (spec: creation-codes, D11). */
export async function enterCode(page: Page, code: string): Promise<void> {
  await page.getByRole("textbox", { name: "Code" }).fill(code);
  await page.getByRole("button", { name: "Next" }).click();
}
