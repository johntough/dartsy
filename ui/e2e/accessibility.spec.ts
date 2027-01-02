import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { bobs27HistoryGame, cricketHistoryGame, finish121HistoryGame, historyMatch, LEAGUE_CODE, roundTheBoardHistoryGame, TOURNAMENT_CODE } from "../src/test/fake-match-engine";
import { HOME_TITLE } from "../src/lib/site";
import { GUIDES } from "../src/lib/guides";
import { dateLimits } from "../src/lib/tournament-time";
import { groupResults, groupsTournament } from "../src/test/fake-groups";
import { draftSeason, fakeLeague, fakePlayOff, fakeResult, INVITATION_CODE, LEAGUE_ID, SEASON_ID } from "../src/test/fake-leagues";
import { registrant } from "../src/test/fake-registrations";
import { fakeTournament, saveVisits, startOnBoard, tournamentInvitationCode, undrawnTournament } from "../src/test/fake-tournaments";
import { enter, enterCode, expect, openHome, openTab, startMatch, test, winLegAsPlayer1 } from "./fixtures";

/*
 * axe's automated checks (WCAG 2.1 A and AA) on each screen. They catch what can be checked by machine (names, roles,
 * contrast, structure), about a third of what matters; the rest needs a person with a screen reader.
 */

/** Each app screen's title, by its path, so that each is told from the others (WCAG 2.4.2). The first match counts. */
const TITLES: [RegExp, string][] = [
  [/^\/match$/, "Match"],
  [/^\/tournament$/, "Tournament"],
  [/^\/tournament\/watch$/, "Watch a match"],
  [/^\/tournament\/administrators$/, "Tournament administrators"],
  [/^\/tournament\/players$/, "Tournament players"],
  [/^\/leagues$/, "Leagues"],
  [/^\/leagues\/new$/, "New league"],
  [/^\/leagues\/join$/, "League invitation"],
  [/^\/leagues\/season\/new$/, "New season"],
  [/^\/leagues\/season\/fixtures$/, "Season fixtures"],
  [/^\/new-match$/, "New match"],
  [/^\/profile$/, "Profile"],
  [/^\/practice$/, "Practice"],
  [/^\/practice\/121-finish$/, "121 Finish"],
  [/^\/practice\/bobs-27$/, "Bob's 27"],
  [/^\/practice\/cricket$/, "Cricket"],
  [/^\/practice\/round-the-board$/, "Round the Board"],
  [/^\/stats$/, "Stats"],
  [/^\/stats\/121-finish$/, "121 Finish history"],
  [/^\/stats\/bobs-27$/, "Bob's 27 history"],
  [/^\/stats\/cricket$/, "Cricket history"],
  [/^\/stats\/lifetime$/, "Lifetime stats"],
  [/^\/stats\/matches$/, "Match history"],
  [/^\/stats\/round-the-board$/, "Round the Board history"],
  [/^\/tournaments$/, "Tournaments"],
  [/^\/tournaments\/new$/, "New tournament"],
  [/^\/tournaments\/join$/, "Tournament invitation"],
  [/^\/tournaments\/venue$/, "A venue's tournaments"],
  [/^\/leagues\/[^/]+$/, "League"],
  [/^\/leagues\/[^/]+\/administrators$/, "League administrators"],
];

/** The title the address showing should have. */
function titleAt(url: string): string {
  const { pathname } = new URL(url);
  const title = TITLES.find(([path]) => path.test(pathname))?.[1];
  return title === undefined ? `(no title is listed for ${pathname})` : `${title} | Dartsy`;
}

/** What axe calls best practice, not WCAG, but a screen reader's user finds their way by: headings and landmarks. */
const STRUCTURE = ["heading-order", "landmark-one-main", "page-has-heading-one"];

async function expectNoViolations(page: Page, screen: string, title?: string) {
  // Next puts the page's <title> back a moment after moving to another screen.
  if (title !== undefined) await expect(page).toHaveTitle(title);
  // Polled together: the address and the title change a moment apart.
  else await expect.poll(async () => (await page.title()) === titleAt(page.url()) || `${await page.title()}, not ${titleAt(page.url())}`).toBe(true);
  // Midway through a fade-in, text is too faint to pass: check what's left once it settles. Looping animations (a
  // pulse) never finish, so they're left out. On a busy machine WebKit can say a fade has finished before it has drawn
  // the end of it, and axe would read the faint styles from the last frame drawn: so wait for the next frame too.
  // (Not waitForFunction, which takes an async function's promise as true.)
  await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const isSettled = () =>
      document
        .getAnimations()
        .every((animation) => animation.playState !== "running" || animation.effect?.getTiming().iterations === Infinity);
    do {
      while (!isSettled()) await frame();
      await frame();
      await frame();
    } while (!isSettled());
  });
  const { violations } = await new AxeBuilder({ page })
    // Without this, axe fetches the page's stylesheets itself, which the CSP blocks (and the test counts). Before
    // withTags: options() replaces the options withTags sets.
    .options({ preload: false, rules: Object.fromEntries(STRUCTURE.map((rule) => [rule, { enabled: true }])) })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical" || STRUCTURE.includes(v.id));
  // A match card's label says what its layout shows ("Ann against Bob. Waiting on Board 2"), so it isn't word for word
  // the text on it, which this rule asks for. Read from the page, as axe cuts long labels short.
  const isMatchCard = async (selector: string) =>
    /\. (View match|View stats|Enter result|Change result|Watch live)$/.test((await page.locator(selector).getAttribute("aria-label")) ?? "");
  const summary: string[] = [];
  for (const v of serious) {
    for (const n of v.nodes) {
      if (v.id === "label-content-name-mismatch" && (await isMatchCard(n.target.join(" ")))) continue;
      summary.push(`${v.impact} ${v.id}: ${n.target.join(" ")}: ${n.failureSummary?.replace(/\s+/g, " ")} ${n.html}`);
    }
  }
  // Soft: one run reports every screen's problems.
  expect.soft(summary, `axe on ${screen}`).toEqual([]);
}

test.describe("signed out", () => {
  test.use({ signedIn: false });

  test("the welcome screen", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Log in with Google" })).toBeVisible();
    await expectNoViolations(page, "the welcome page", HOME_TITLE);
    // Each picture is there once it's scrolled to, in the theme showing.
    for (const picture of await page.locator("main img:visible").all()) {
      await picture.scrollIntoViewIfNeeded();
      await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(780);
    }
    await page.screenshot({ path: test.info().outputPath("welcome.png"), fullPage: true });
    await page.setViewportSize({ width: 320, height: 568 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.screenshot({ path: test.info().outputPath("welcome-small.png"), fullPage: true });
  });

  test("the guides, from the welcome page", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("banner").getByRole("link", { name: "Guides" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Guides" })).toBeVisible();
    await expectNoViolations(page, "the list of guides", "Darts guides | Dartsy");
    await page.getByRole("link", { name: GUIDES.league.title }).click();
    await expect(page.getByRole("heading", { level: 1, name: GUIDES.league.title })).toBeVisible();
  });

  // Each in a test of its own, and without scrolling through the pictures (src/app/guides/guides.test.tsx checks they're
  // there): CI's WebKit draws these long pages so slowly that it held up the test running beside this one.
  for (const { path, title, searchTitle } of Object.values(GUIDES)) {
    test(`the guide "${title}", on a small phone too`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
      await expectNoViolations(page, title, `${searchTitle} | Dartsy`);
      await page.setViewportSize({ width: 320, height: 568 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    });
  }

  test("the login on any other screen", async ({ page }) => {
    await page.goto("/practice");
    await expect(page.getByText("Please log in to start playing.")).toBeVisible();
    await expectNoViolations(page, "the login on another screen");
  });

  test("an address with nothing at it", async ({ page }) => {
    const response = await page.goto("/nothing-here");
    expect(response!.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expectNoViolations(page, "page not found", "Page not found | Dartsy");
    await page.getByRole("link", { name: "Go to Dartsy" }).click();
    await expect(page.getByRole("button", { name: "Log in with Google" })).toBeVisible();
  });

  test("the files for home screens and search engines", async ({ page, request }) => {
    await page.goto("/");
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", /^\/apple-icon/);
    for (const path of ["/manifest.webmanifest", "/robots.txt", "/sitemap.xml", "/images/icons/icon-192.png", (await page.locator('link[rel="apple-touch-icon"]').getAttribute("href"))!]) {
      expect((await request.get(path)).status(), path).toBe(200);
    }
  });

  test("the privacy policy, from the welcome screen, on a small phone too", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Privacy policy" }).click();
    await expect(page.getByRole("heading", { name: "Privacy policy" })).toBeVisible();
    await expectNoViolations(page, "the privacy policy", "Dartsy privacy policy");
    await page.setViewportSize({ width: 320, height: 568 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.screenshot({ path: test.info().outputPath("privacy.png"), fullPage: true });
    await page.getByRole("link", { name: "Go to Dartsy" }).click();
    await expect(page.getByRole("button", { name: "Log in with Google" })).toBeVisible();
  });

  test("the terms of service, from the welcome screen, on a small phone too", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Terms of service" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Terms of service" })).toBeVisible();
    await expectNoViolations(page, "the terms of service", "Dartsy terms of service");
    await page.setViewportSize({ width: 320, height: 568 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.screenshot({ path: test.info().outputPath("terms.png"), fullPage: true });
  });

  test("the accessibility statement, from the welcome screen, on a small phone too", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Accessibility" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Accessibility" })).toBeVisible();
    await expectNoViolations(page, "the accessibility statement", "Accessibility | Dartsy");
    await page.setViewportSize({ width: 320, height: 568 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.screenshot({ path: test.info().outputPath("accessibility.png"), fullPage: true });
  });

  test("a shared tournament's login", async ({ page }) => {
    await page.goto("/tournament?id=00000000-0000-4000-8000-000000000001");
    await expect(page.getByRole("button", { name: "Login" })).toBeVisible();
    await expectNoViolations(page, "a shared tournament's login");
  });
});

test("Play, setup, game, match stats, lifetime stats and profile screens", async ({ page, api }) => {
  Object.assign(api.lifetimeStats, { gamesPlayed: 2, numberOfDartsThrown: 90, totalScore: 1500, doublesHit: 1, dartsAtDouble: 4 });
  await openHome(page);
  await expect(page.getByRole("button", { name: /3-Dart Average/ })).toContainText("50.00");
  await expectNoViolations(page, "Play", HOME_TITLE);

  await page.getByRole("button", { name: "New Match" }).click();
  await expectNoViolations(page, "setup: opponent");
  await page.getByRole("button", { name: "Someone here" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expectNoViolations(page, "setup: starting score");
  await page.getByRole("button", { name: "Next" }).click();
  await expectNoViolations(page, "setup: legs");
  await page.getByRole("button", { name: "Start Game" }).click();

  await enter(page, 100);
  // A digit typed, so Delete and Enter are enabled: axe skips disabled controls.
  await page.getByRole("button", { name: "4", exact: true }).click();
  await expectNoViolations(page, "game");
  await page.getByRole("button", { name: "Delete last digit" }).click();
  // Away from the match, Play offers it to resume.
  await page.goBack();
  await expect(page.getByRole("button", { name: /^Resume Match/ })).toBeVisible();
  await expectNoViolations(page, "Play, with a match to resume", HOME_TITLE);
  await page.getByRole("button", { name: /^Resume Match/ }).click();
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "Match Stats" }).click();
  await expectNoViolations(page, "match stats");
  await page.getByRole("button", { name: "Back to Game" }).click();
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "End Game" }).click();
  await page.getByRole("button", { name: "End game" }).click();

  await openTab(page, "Stats");
  await expectNoViolations(page, "Stats");
  await page.getByRole("button", { name: "Lifetime Stats" }).click();
  await expect(page.getByRole("heading", { name: "Lifetime Stats" })).toBeVisible();
  await expectNoViolations(page, "lifetime stats");

  await page.getByRole("button", { name: "Edit profile" }).click();
  // Until it's open, the title checked for is still the last screen's.
  await expect(page.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();
  await expectNoViolations(page, "profile");

  await page.getByRole("button", { name: "Delete Account" }).click();
  await expect(page.getByRole("alertdialog", { name: "Delete Your Account?" })).toBeVisible();
  await expectNoViolations(page, "deleting the account");
});

test("with a keyboard: the focus follows the screens, and the score is said", async ({ page }) => {
  await openHome(page);
  const press = async (name: string | RegExp) => {
    await page.getByRole("button", { name }).focus();
    await page.keyboard.press("Enter");
  };
  await press("New Match");
  await expect(page.getByRole("heading", { level: 1, name: "New Match" })).toBeFocused();
  await press(/^Someone here/);
  await expect(page.getByText("Step 2 of 4: Players")).toBeFocused();
  await press("Next");
  await press("Next");
  await press("Start Game");
  await expect(page.getByRole("heading", { level: 1, name: /^Alice v / })).toBeFocused();

  await enter(page, 100);
  await expect(page.getByText(/^Alice scored 100, 401 left\. .+ to throw, 501 left\.$/)).toHaveAttribute("aria-live", "polite");
  await press("Menu");
  await press("Match Stats");
  await expect(page.getByRole("heading", { level: 1, name: /^Alice v / })).toBeFocused();

  await page.goto("/");
  await openTab(page, "Practice");
  await expect(page.getByRole("heading", { level: 1, name: "Practice" })).toBeFocused();
});

test("an error message", async ({ page }) => {
  await openHome(page);
  await startMatch(page, "Someone here");
  await enter(page, 181);
  await expect(page.getByText("Maximum score is 180.", { exact: true })).toBeVisible();
  await expectNoViolations(page, "an error message");
});

test("the game history screens", async ({ page, api }) => {
  api.history = [
    historyMatch("m2", "2026-12-10T18:30:00.000Z"),
    historyMatch("m1", "2026-12-09T18:30:00.000Z", { won: false }),
  ];
  await openHome(page);

  await openTab(page, "Stats");
  await page.getByRole("button", { name: "Match History" }).click();
  await expect(page.getByText("vs Bob").first()).toBeVisible();
  await expectNoViolations(page, "match history");

  await page.getByRole("button", { name: /Won 2–1/ }).click();
  await expect(page.getByRole("heading", { name: "Leg 3" })).toBeVisible();
  await expectNoViolations(page, "a match from the history");
});

test("the Round the Board history screens", async ({ page, api }) => {
  api.roundTheBoardHistory = [roundTheBoardHistoryGame("g1", "2026-12-10T18:30:00.000Z")];
  await openHome(page);

  await openTab(page, "Practice");
  await expectNoViolations(page, "Practice");
  await openTab(page, "Stats");
  await page.getByRole("button", { name: "Round The Board History" }).click();
  await expect(page.getByRole("button", { name: /81 darts/ })).toBeVisible();
  await expectNoViolations(page, "Round the Board history");

  await page.getByRole("button", { name: /81 darts/ }).click();
  await expect(page.getByRole("table", { name: "Darts and success rate at each double" })).toBeVisible();
  await expectNoViolations(page, "a Round the Board game from the history");
});

test("the Round the Board screens", async ({ page }) => {
  await openHome(page);

  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start Round The Board" }).click();
  await page.getByRole("button", { name: "Miss" }).click();
  await page.getByRole("button", { name: "Hit", exact: true }).click();
  await expectNoViolations(page, "Round the Board");

  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "Game History" }).click();
  await expect(page.getByRole("button", { name: "Back to Game" })).toBeVisible();
  await expectNoViolations(page, "Round the Board game so far");
  await page.getByRole("button", { name: "Back to Game" }).click();

  for (let double = 2; double <= 20; double++) await page.getByRole("button", { name: "Hit", exact: true }).click();
  await expect(page.getByRole("button", { name: "Play Again" })).toBeEnabled();
  await expectNoViolations(page, "the Round the Board result");
});

test("the Bob's 27 screens", async ({ page, api }) => {
  api.bobs27History = [
    bobs27HistoryGame("g2", "2026-12-20T18:30:00.000Z"),
    bobs27HistoryGame("g1", "2026-12-19T18:30:00.000Z", [0, 0, 0, 0, 0]),
  ];
  await openHome(page);

  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start Bob's 27" }).click();
  await page.getByRole("button", { name: "1 hit", exact: true }).click();
  await page.getByRole("button", { name: "0 hits" }).click();
  await expectNoViolations(page, "Bob's 27");

  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "Game History" }).click();
  await expect(page.getByRole("button", { name: "Back to Game" })).toBeVisible();
  await expectNoViolations(page, "Bob's 27 game so far");
  await page.getByRole("button", { name: "Back to Game" }).click();

  // 29, 25, then 19, 11 and 1: double 6 busts.
  for (let double = 3; double <= 6; double++) await page.getByRole("button", { name: "0 hits" }).click();
  const question = page.getByRole("alertdialog", { name: "Is that a bust?" });
  await expect(question).toBeVisible();
  await expectNoViolations(page, "the question before a bust");
  await question.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByRole("button", { name: "Play Again" })).toBeEnabled();
  await expectNoViolations(page, "the Bob's 27 result");

  await page.getByRole("button", { name: "View History" }).click();
  await expect(page.getByRole("button", { name: /personal best 497/ })).toBeVisible();
  await expectNoViolations(page, "Bob's 27 history");
  await page.getByRole("button", { name: /personal best 497/ }).click();
  await expect(page.getByRole("table", { name: "Hits, points and score in each round" })).toBeVisible();
  await expectNoViolations(page, "a Bob's 27 game from the history");
});

test("the 121 Finish screens", async ({ page, api }) => {
  api.finish121History = [
    finish121HistoryGame("g2", "2026-12-20T18:30:00.000Z"),
    finish121HistoryGame("g1", "2026-12-19T18:30:00.000Z", [0, 0]),
  ];
  await openHome(page);

  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start 121 Finish" }).click();
  await page.getByRole("button", { name: "Missed" }).click();
  await expectNoViolations(page, "121 Finish");

  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "Game History" }).click();
  await expect(page.getByRole("button", { name: "Back to Game" })).toBeVisible();
  await expectNoViolations(page, "121 Finish game so far");
  await page.getByRole("button", { name: "Back to Game" }).click();

  await page.getByRole("button", { name: "Finish", exact: true }).click();
  const question = page.getByRole("alertdialog", { name: "Finish the game?" });
  await expect(question).toBeVisible();
  await expectNoViolations(page, "the question before finishing 121 Finish");
  await question.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByRole("button", { name: "Play Again" })).toBeEnabled();
  await expectNoViolations(page, "the 121 Finish result");

  await page.getByRole("button", { name: "View History" }).click();
  await expect(page.getByRole("button", { name: /personal best/ })).toBeVisible();
  await expectNoViolations(page, "121 Finish history");
  await page.getByRole("button", { name: /personal best/ }).click();
  await expect(page.getByRole("table", { name: "Target and result of each attempt" })).toBeVisible();
  await expectNoViolations(page, "a 121 Finish game from the history");
});

test("the Cricket screens", async ({ page, api }) => {
  api.cricketHistory = [
    cricketHistoryGame("g2", "2026-12-20T18:30:00.000Z"),
    cricketHistoryGame("g1", "2026-12-19T18:30:00.000Z", {
      botLevel: 6,
      firstThrower: "bot",
      visits: [["T20", "T19", "T18"], ["M", "M", "M"], ["T17", "T16", "T15"], ["S20", "M", "M"], ["D25", "S25"]],
    }),
  ];
  await openHome(page);

  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start Cricket" }).click();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeVisible();
  await expectNoViolations(page, "Cricket's settings");
  await page.getByRole("button", { name: /Beginner/ }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();

  await page.getByRole("button", { name: /^20, / }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectNoViolations(page, "the choice of bed");
  await page.getByRole("dialog").getByRole("button", { name: /^Treble/ }).click();
  await expectNoViolations(page, "Cricket, part way through a visit");
  for (const target of ["19", "18"]) {
    await page.getByRole("button", { name: new RegExp(`^${target}, `) }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^Treble/ }).click();
  }
  await expect(page.getByText("Throwing…")).toBeVisible();
  await expectNoViolations(page, "Cricket, the bot throwing");
  await expect(page.getByText("Dart 1")).toBeVisible({ timeout: 10_000 });
  await expectNoViolations(page, "Cricket, the bot's darts on the board");

  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "Game History" }).click();
  await expect(page.getByRole("button", { name: "Back to Game" })).toBeVisible();
  await expectNoViolations(page, "Cricket game so far");
  await page.getByRole("button", { name: "Back to Game" }).click();

  for (const target of ["17", "16", "15"]) {
    await page.getByRole("button", { name: new RegExp(`^${target}, `) }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^Treble/ }).click();
  }
  await expect(page.getByText("Dart 1")).toBeVisible({ timeout: 10_000 });
  for (const bed of ["Bullseye", "Outer bull"]) {
    await page.getByRole("button", { name: /^Bull, / }).click();
    await page.getByRole("dialog").getByRole("button", { name: new RegExp(`^${bed}`) }).click();
  }
  const question = page.getByRole("alertdialog", { name: "Outer bull?" });
  await expect(question).toBeVisible();
  await expectNoViolations(page, "the question before the winning dart");
  await question.getByRole("button", { name: "Win the game" }).click();
  await expect(page.getByRole("button", { name: "Play Again" })).toBeEnabled();
  await expectNoViolations(page, "the Cricket result");

  await page.getByRole("button", { name: "View History" }).click();
  // This game and g2 share the best MPR, so both are marked.
  await expect(page.getByRole("button", { name: /personal best/ })).toHaveCount(2);
  await expectNoViolations(page, "Cricket history");
  await page.getByRole("button", { name: /Lost/ }).click();
  await expect(page.getByRole("table")).toBeVisible();
  await expectNoViolations(page, "a lost Cricket game from the history");
});

test("the tournament screens", async ({ page, api }) => {
  api.tournaments = [
    fakeTournament({ results: [{ top: 2, bottom: 0 }, { walkover: "bottom" }, { top: 1, bottom: 2 }] }),
    fakeTournament({
      tournamentId: "00000000-0000-4000-8000-000000000002",
      creatorSubject: "sub-alice",
      name: "Saturday Cup",
      startsAt: "2026-12-12T19:00:00.000Z",
      players: ["Ann", "Bob", "Cat", "Dan", "Eve"],
    }),
    undrawnTournament({ tournamentId: "00000000-0000-4000-8000-000000000003", creatorSubject: "sub-alice", name: "Sunday Cup" }),
  ];
  await openHome(page);

  await openTab(page, "Tournaments");
  await expect(page.getByRole("button", { name: /^Saturday Cup/ })).toBeVisible();
  await expectNoViolations(page, "the tournament list: live");
  await page.getByRole("tab", { name: "Upcoming" }).click();
  await expect(page.getByRole("button", { name: /^Sunday Cup/ })).toBeVisible();
  await expectNoViolations(page, "the tournament list: upcoming");
  await page.getByRole("tab", { name: "Results" }).click();
  await expect(page.getByRole("button", { name: /^Friday Knockout/ })).toBeVisible();
  await expectNoViolations(page, "the tournament list: results");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Code" })).toBeVisible();
  await expectNoViolations(page, "create: the code");
  await enterCode(page, "T-0000-0000-0000");
  await expect(page.getByText(/^This code can't be used/)).toBeVisible();
  await expectNoViolations(page, "create: a code that can't be used");
  await page.screenshot({ path: test.info().outputPath("code-refused.png") });
  await enterCode(page, TOURNAMENT_CODE);
  await page.getByRole("combobox", { name: "Venue" }).fill("cr");
  await expect(page.getByRole("option", { name: "The Crown" })).toBeVisible();
  await expectNoViolations(page, "create: name, venue and format");
  await page.getByRole("combobox", { name: "Venue" }).press("Escape");
  await page.getByRole("switch", { name: "Keep format throughout tournament" }).click();
  await page.getByLabel("Time").fill("19:30");
  await page.getByLabel("Date").fill("2020-01-01");
  await expect(page.getByText("Choose today or a later date")).toBeVisible();
  await expectNoViolations(page, "create: format by round, and a date that has passed");
  await page.getByLabel("Date").fill(dateLimits(new Date()).max);
  await page.getByRole("combobox", { name: "Venue" }).fill("The Crown");
  await page.getByRole("button", { name: "Next" }).click();
  const player = page.getByRole("textbox", { name: "Player name" });
  for (const name of ["Ann", "Ann"]) {
    await player.fill(name);
    await player.press("Enter");
  }
  await expect(page.getByText("Ann is already in the list")).toBeVisible();
  await expectNoViolations(page, "create: players");
  for (let step = 0; step < 2; step++) await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: /^Friday Knockout/ }).click();
  await expect(page.getByText("Dan wins!")).toBeVisible();
  await expectNoViolations(page, "a finished tournament, read-only");

  await page.goto("/tournament?id=00000000-0000-4000-8000-000000000003");
  await expect(page.getByText("The draw hasn't been made yet.")).toBeVisible();
  await expectNoViolations(page, "a tournament before its draw");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expectNoViolations(page, "editing a tournament");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Make the Draw" }).click();
  await expectNoViolations(page, "making the draw");

  await page.goto("/tournament?id=00000000-0000-4000-8000-000000000002");
  await page.getByRole("button", { name: /^Quarter-finals: Bob against Cat/ }).click();
  await expectNoViolations(page, "a result");
  await page.getByRole("button", { name: "Rename Bob" }).click();
  await expectNoViolations(page, "renaming a player");
});

test("a tournament's administrators, and an invitation to be one", async ({ page, api }) => {
  const others = [{ adminId: "a1", subject: "sub-morgan", name: "Morgan" }];
  const cup = fakeTournament({ creatorSubject: "sub-alice", creatorName: "Alice", others });
  api.tournaments = [cup];
  await page.goto(`/tournament?id=${cup.tournamentId}`);
  await page.getByRole("button", { name: "Administrators" }).click();
  await page.getByRole("button", { name: "Invite an administrator" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expectNoViolations(page, "a new invitation to run a tournament");
  await page.getByRole("button", { name: "Done" }).click();
  await expectNoViolations(page, "a tournament's administrators");

  cup.creatorSubject = "sub-bob";
  await page.goto(`/tournaments/join#${tournamentInvitationCode(cup.tournamentId)}`);
  await expect(page.getByRole("heading", { name: "Help run Friday Knockout" })).toBeVisible();
  await expectNoViolations(page, "an invitation to run a tournament");
});

test("the screens of a tournament scored on boards", async ({ page, api }) => {
  const now = new Date().toISOString();
  const players = ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"];
  const stats = { 0: historyMatch("m", now) };
  const mine = { creatorSubject: "sub-alice", scoring: { startingScore: 501, boardCount: 3 }, stats };
  api.tournaments = [
    fakeTournament({
      ...mine,
      players,
      results: [{ top: 2, bottom: 1 }, ...Array(6).fill(null)],
      schedule: { 1: { state: "live", board: 1, legs: { top: 1, bottom: 0 } }, 2: { state: "waiting", board: 2 }, 3: { state: "held" } },
      paired: { 1: { pairedAt: now, lastSeenAt: now } },
    }),
    fakeTournament({
      ...mine,
      tournamentId: "00000000-0000-4000-8000-000000000002",
      results: [{ top: 2, bottom: 1 }, { top: 2, bottom: 0 }, { walkover: "top" }],
      corrected: [1],
      championStats: {
        name: "Ann",
        legsWon: 2,
        legsLost: 1,
        run: [
          { matchIndex: 0, round: "Semi-finals", opponent: "Bob", legs: { won: 2, lost: 1 }, hasStats: true, totals: { score: 1242, darts: 39 } },
          { matchIndex: 2, round: "Final", opponent: "Cat", legs: null, hasStats: false },
        ],
        stats: {
          matchesCounted: 1,
          highestCheckout: 120,
          bestLeg: 13,
          oneHundredAndEightyCount: 1,
          oneHundredAndFortyCount: 2,
          oneHundredCount: 3,
          totalMatchScore: 1242,
          totalMatchDartsThrown: 39,
          firstNineScore: 800,
          firstNineDartsThrown: 27,
          dartsAtDouble: 4,
          doublesHit: 2,
        },
      },
    }),
  ];
  const shot = (name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });
  const dialog = page.getByRole("alertdialog");

  await page.goto("/tournament?id=00000000-0000-4000-8000-000000000001");
  await expect(page.getByText("Live · Board 1")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("organiser.png"), fullPage: true });
  await expectNoViolations(page, "a scored tournament, for its organiser");
  await page.getByRole("button", { name: "Pair Board 2" }).click();
  await expect(page.getByRole("img", { name: "QR code to pair Board 2" })).toBeVisible();
  await expectNoViolations(page, "pairing a board");
  await shot("pairing");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Unpair Board 1" }).click();
  await expect(dialog).toBeVisible();
  await expectNoViolations(page, "unpairing a board");
  await page.getByRole("button", { name: "Keep It" }).click();

  await page.getByRole("button", { name: /^Quarter-finals: Cat 1, Dan 0/ }).click();
  await expect(dialog).toBeVisible();
  await expectNoViolations(page, "a match being played");
  await page.getByRole("button", { name: "Abandon Match" }).click();
  await expect(page.getByText(/Scores for this match will be lost/)).toBeVisible();
  await expectNoViolations(page, "abandoning a match");
  await page.getByRole("button", { name: "Keep Playing" }).click();
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: /^Quarter-finals: Gus against Hal/ }).click();
  await expect(dialog).toBeVisible();
  await expectNoViolations(page, "a match on hold");
  await shot("held");
  await page.getByRole("button", { name: "Move to Another Board" }).click();
  await expect(page.getByText("Move to which board?")).toBeVisible();
  await expectNoViolations(page, "moving a match");
  await shot("move");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: /^Quarter-finals: Ann 2, Bob 1/ }).click();
  await page.getByRole("button", { name: "View Stats" }).click();
  await expect(page.getByRole("button", { name: "Back to Tournament", exact: true }).first()).toBeVisible();
  await expectNoViolations(page, "a scored match's stats");

  await page.goto("/tournament?id=00000000-0000-4000-8000-000000000002");
  await page.getByRole("button", { name: /Ann wins!/ }).click();
  await expect(page.getByText("From 1 of 2 matches")).toBeVisible();
  await expectNoViolations(page, "the winner's stats");
  await expect(page).toHaveURL(/&view=winner$/);
  await page.screenshot({ path: test.info().outputPath("champion.png"), fullPage: true });
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 568 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.screenshot({ path: test.info().outputPath("champion-320.png") });
  await page.setViewportSize(size);

  await page.goto("/tournaments/new");
  await enterCode(page, TOURNAMENT_CODE);
  await page.getByRole("tab", { name: "Draw and scoring" }).click();
  await expect(page.getByRole("slider", { name: "Number of boards" })).toBeVisible();
  await expectNoViolations(page, "create: scored on boards");
  await page.screenshot({ path: test.info().outputPath("wizard.png"), fullPage: true });

  await page.getByRole("tab", { name: "Draw, scoring & live viewing" }).click();
  await expect(page.getByText(/anyone signed in can watch a live match/)).toBeVisible();
  await expectNoViolations(page, "create: with live viewing");
  await page.screenshot({ path: test.info().outputPath("wizard-live-viewing.png"), fullPage: true });
});

test("the screens of a tournament with groups, on a small phone too", async ({ page, api }) => {
  // Long names, and the widest numbers there can be: they all fit (group-tournaments, D27).
  const groups = [["Bartholomew Featherstonehaugh", "Wolfeschlegelsteinhausen", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"], ["Ivy", "Jon", "Kim", "Lee", "Mia", "Ned", "Oli", "Pat"]];
  const first = { top: 2, bottom: 0 };
  // Everything in Group 1 but its last match.
  const results = Array(59).fill(null).fill(first, 3, 30);
  const totals = Object.fromEntries(Array.from({ length: 27 }, (_, i) => [i + 3, { top: [1002, 20] as [number, number], bottom: [900, 21] as [number, number] }]));
  const stage = { groups, totals, removed: [15] };
  const second = "00000000-0000-4000-8000-000000000002";
  api.tournaments = [
    groupsTournament({ results, schedule: { 31: { state: "live", board: 2, legs: { top: 1, bottom: 0 } } } }, stage),
    groupsTournament({ tournamentId: second, results: groupResults(), creatorSubject: "sub-alice" }),
    // Three in a circle: nearest the bull is needed.
    groupsTournament({ tournamentId: second.replace(/2$/, "3"), results: groupResults().with(7, { top: 0, bottom: 2 }) }),
    // The same, but averages separate them; and a semi-final is on hold.
    groupsTournament(
      { tournamentId: second.replace(/2$/, "4"), results: groupResults().with(7, { top: 0, bottom: 2 }), schedule: { 0: { state: "held" } }, creatorSubject: "sub-alice" },
      {
        groups: [[...groups[0]!.slice(0, 4)], ["Eve", "Fay", "Gus", "Hal"]],
        totals: { 3: { top: [900, 30], bottom: [1002, 30] }, 5: { top: [1002, 45], bottom: [900, 45] } },
      },
    ),
  ];
  const path = "/tournament?id=00000000-0000-4000-8000-000000000001";
  const checks: [string, string, () => Promise<void>][] = [
    ["groups", path, () => expect(page.getByRole("table")).toHaveCount(2)],
    ["group", `${path}&group=1`, () => expect(page.getByRole("region", { name: "Results" })).toBeVisible()],
    ["now", `${path}&tab=now`, () => expect(page.getByText("Live · Board 2")).toBeVisible()],
    ["no-knockout", `${path}&tab=knockout`, () => expect(page.getByText(/^The knockout draw will be shown/)).toBeVisible()],
    ["knockout", `/tournament?id=${second}`, () => expect(page.getByRole("group", { name: "The draw" })).toBeVisible()],
    ["bull", `/tournament?id=${second.replace(/2$/, "3")}&tab=groups`, () => expect(page.getByText("Nearest the bull needed: Ann, Bob and Cat.")).toBeVisible()],
    ["average", `/tournament?id=${second.replace(/2$/, "4")}&tab=groups`, () => expect(page.getByText(/^Level after head to head, so separated by 3-dart average: Cat, Wolfeschlegelsteinhausen and Bartholomew/)).toBeVisible()],
    ["held", `/tournament?id=${second.replace(/2$/, "4")}&tab=now`, () => expect(page.getByRole("region", { name: "On hold" }).getByRole("listitem")).toHaveCount(1)],
  ];
  const size = page.viewportSize()!;
  for (const [name, address, isShown] of checks) {
    await page.setViewportSize(size);
    await page.goto(address);
    await isShown();
    await expectNoViolations(page, `a tournament with groups: ${name}`);
    await page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });
    await page.setViewportSize({ width: 320, height: 568 });
    // Neither the page nor a table is wider than the screen; the bracket scrolls inside itself.
    const widest = () => page.evaluate(() => Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll("table")].map((table) => table.getBoundingClientRect().right)));
    await expect.poll(widest).toBeLessThanOrEqual(320);
    await page.screenshot({ path: test.info().outputPath(`${name}-320.png`), fullPage: true });
  }
  // Still 320 px wide: who marks each match fits below it, so the draw doesn't scroll up and down.
  await page.goto(`/tournament?id=${second}`);
  const draw = page.getByRole("group", { name: "The draw" });
  await expect(draw.getByText("Marker: loser of the later semi-final")).toBeVisible();
  expect(await draw.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true);
  await page.goto(`/tournament?id=${second}&group=1`);
  await page.getByRole("button", { name: /^Group 1: Bob 2, Cat 0/ }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expectNoViolations(page, "a group match, for its organiser");
});

test.describe("a public tournament, signed out", () => {
  test.use({ signedIn: false });

  test("its tabs, a group's page and a live match, on a small phone too", async ({ page, api }) => {
    const path = "/tournament?id=00000000-0000-4000-8000-000000000001";
    const groups = [["Bartholomew Featherstonehaugh", "Wolfeschlegelsteinhausen", "Cat", "Dan"], ["Eve", "Fay", "Gus", "Hal"]];
    api.tournaments = [groupsTournament({ schedule: { 3: { state: "live", board: 1, legs: { top: 1, bottom: 0 } }, 5: { state: "held" } } }, { groups })];
    const size = page.viewportSize()!;
    for (const [name, query] of [["groups", ""], ["now", "&tab=now"], ["knockout", "&tab=knockout"], ["group", "&group=1"]] as const) {
      await page.setViewportSize(size);
      await page.goto(`${path}${query}`);
      await expect(page.getByRole("heading", { level: 1, name: name === "group" ? "Group 1" : "Friday Groups" })).toBeVisible();
      await expectNoViolations(page, `a public tournament: ${name}`);
      await page.setViewportSize({ width: 320, height: 568 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
      await page.screenshot({ path: test.info().outputPath(`public-${name}-320.png`), fullPage: true });
    }
    await page.getByRole("button", { name: /^Group 1: Wolfeschlegelsteinhausen 1, Cat 0/ }).click();
    await expect(page.getByRole("button", { name: "Log in to Watch Live" })).toBeVisible();
    await expectNoViolations(page, "a public tournament's live match");
    // The sheet doesn't scroll sideways, so the long name doesn't push the legs out of sight.
    expect(await page.getByRole("alertdialog").evaluate((sheet) => sheet.scrollWidth <= sheet.clientWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath("public-live-320.png") });
  });
});

test("setting up a tournament with groups, on a small phone too", async ({ page, api }) => {
  const size = page.viewportSize()!;
  const check = async (name: string) => {
    await page.setViewportSize(size);
    await expectNoViolations(page, `setting up groups: ${name}`);
    await page.setViewportSize({ width: 320, height: 568 });
    const fits = () => page.evaluate(() => [document.documentElement, ...document.querySelectorAll("[role=alertdialog], [role=tab], main *:has(> button)")].every((element) => element.scrollWidth <= element.clientWidth));
    await expect.poll(fits, name).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`setup-${name}-320.png`), fullPage: true });
    await page.setViewportSize(size);
  };
  await page.goto("/tournaments/new");
  await enterCode(page, TOURNAMENT_CODE);
  await page.getByRole("radio", { name: "Groups, then knockout" }).check();
  await check("details");
  await page.getByRole("switch", { name: "Anyone with the link can view" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("setup-details-end.png") });
  await page.getByRole("combobox", { name: "Venue" }).fill("The Crown");
  await page.getByRole("combobox", { name: "Venue" }).press("Escape");
  await page.getByLabel("Date").fill(dateLimits(new Date()).max);
  await page.getByLabel("Time").fill("19:30");
  await page.getByRole("button", { name: "Next" }).click();
  const players = Array.from({ length: 24 }, (_, i) => `Player ${i + 1}`);
  for (const name of players) {
    await page.getByRole("textbox", { name: "Player name" }).fill(name);
    await page.getByRole("textbox", { name: "Player name" }).press("Enter");
  }
  await check("players");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText(/^24 players: 4 groups of 6/)).toBeVisible();
  await check("groups");

  api.tournaments = [groupsTournament({ creatorSubject: "sub-alice", players }, { groups: [], groupCount: 4 })];
  await page.goto("/tournament?id=00000000-0000-4000-8000-000000000001");
  await expect(page.getByText(/^Pair every board/)).toBeVisible();
  await check("undrawn");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await check("edit");
});

test("registering for a tournament, on a small phone too", async ({ page, api }) => {
  const size = page.viewportSize()!;
  // As long as names can be.
  const long = (name: string) => `${name} Featherstonehaughs`.slice(0, 24);
  const cup = undrawnTournament({
    players: [long("Ann"), "Alice"],
    registrations: [{ ...registrant("Bob"), name: long("Bob") }],
    isRegistrationOpen: true,
    maxPlayers: 4,
  });
  api.tournaments = [cup];
  const check = async (name: string) => {
    await page.setViewportSize(size);
    await expectNoViolations(page, `registering for a tournament: ${name}`);
    await page.setViewportSize({ width: 320, height: 568 });
    const fits = () => page.evaluate(() => [document.documentElement, ...document.querySelectorAll("[role=alertdialog], main section")].filter((element) => element.scrollWidth > element.clientWidth).map(({ className }) => className));
    await expect.poll(fits, name).toEqual([]);
    await page.screenshot({ path: test.info().outputPath(`registering-${name}-320.png`), fullPage: true });
    await page.setViewportSize(size);
  };
  await page.goto(`/tournament?id=${cup.tournamentId}`);
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByText(/is already called Alice/)).toBeVisible();
  await check("taken");
  await page.getByRole("textbox", { name: "Your name" }).fill(long("Alice"));
  await page.getByRole("alertdialog").getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByText(`You're registered as ${long("Alice")}`)).toBeVisible();
  await check("registered");
  await page.getByRole("button", { name: "Withdraw" }).click();
  await check("withdraw");
  await page.getByRole("alertdialog").getByRole("button", { name: "Withdraw" }).click();
  await expect(page.getByRole("button", { name: "Register", exact: true })).toBeVisible();

  // Full: the reserve list, and its mark in the list of tournaments.
  cup.registrations = [...cup.registrations!, { ...registrant("Cat"), name: long("Cat") }];
  await page.reload();
  await page.getByRole("button", { name: "Join the Reserve List" }).click();
  await page.getByRole("textbox", { name: "Your name" }).fill(long("Alice"));
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.getByText("You're on the reserve list, 1 of 1")).toBeVisible();
  await check("reserve");
  await page.goto("/tournaments?tab=upcoming");
  await expect(page.getByRole("button", { name: /^Friday Knockout.*Reserve/ })).toBeVisible();
  await check("list");
});

test("a tournament's players before its draw, on a small phone too", async ({ page, api }) => {
  const size = page.viewportSize()!;
  // As long as names can be.
  const long = (name: string) => `${name} Featherstonehaughs`.slice(0, 24);
  const registrations = [
    ...["Ann", "Bob", "Cat"].map((name) => ({ ...registrant(name), name: long(name) })),
    { ...registrant("Dan", "confirmed"), name: long("Dan") },
    { ...registrant("Eve", "reserve"), name: long("Eve") },
  ];
  const cup = undrawnTournament({ creatorSubject: "sub-alice", players: [long("Dan"), long("Fay"), long("Gus")], registrations, isRegistrationOpen: true, maxPlayers: 5 });
  api.tournaments = [cup];
  const check = async (name: string) => {
    await page.setViewportSize(size);
    await expectNoViolations(page, `a tournament's players: ${name}`);
    await page.setViewportSize({ width: 320, height: 568 });
    const fits = () => page.evaluate(() => [document.documentElement, ...document.querySelectorAll("[role=alertdialog], main *:has(> button)")].filter((element) => element.scrollWidth > element.clientWidth).map(({ className }) => className));
    await expect.poll(fits, name).toEqual([]);
    await page.screenshot({ path: test.info().outputPath(`players-${name}-320.png`), fullPage: true });
    await page.setViewportSize(size);
  };
  await page.goto(`/tournament/players?id=${cup.tournamentId}`);
  await page.getByRole("checkbox", { name: "Select all" }).check();
  await expect(page.getByText(/^That's 1 too many/)).toBeVisible();
  await check("too-many");
  await page.getByRole("textbox", { name: "Player name" }).fill(long("Ann"));
  await page.getByRole("textbox", { name: "Player name" }).press("Enter");
  await check("refused");
  await page.getByRole("button", { name: `Remove ${long("Ann")}` }).click();
  await check("remove");
});

test("running a tournament's groups, on a small phone too", async ({ page, api }) => {
  const long = "Bartholomew Featherstonehaugh";
  const groups = [[long, "Wolfeschlegelsteinhausen", "Cat", "Dan"], ["Eve", "Fay", "Gus", "Hal"]];
  const mine = { creatorSubject: "sub-alice" };
  const second = "00000000-0000-4000-8000-000000000002";
  api.tournaments = [
    groupsTournament({ ...mine, results: groupResults().with(7, { top: 0, bottom: 2 }) }, { groups }),
    groupsTournament({ ...mine, tournamentId: second, schedule: { 9: { state: "live", board: 2, legs: { top: 1, bottom: 0 } } } }, { groups }),
  ];
  const press = (name: string | RegExp) => page.getByRole("button", { name }).first().click();
  const checks: [string, string, () => Promise<void>][] = [
    ["prompt", "/tournament?id=00000000-0000-4000-8000-000000000001", async () => {}],
    ["bull", "/tournament?id=00000000-0000-4000-8000-000000000001&group=1", async () => {
      await press("Record Nearest the Bull");
      await press(/Featherstonehaugh$/);
    }],
    ["remove", `/tournament?id=${second}&group=2`, () => press("Remove a Player")],
    ["remove-confirm", `/tournament?id=${second}&group=1`, async () => {
      await press("Remove a Player");
      await press(long);
    }],
    ["marker", `/tournament?id=${second}&group=1`, async () => {
      await press(/^Group 1: Cat against Dan/);
      await press("Change Marker");
    }],
  ];
  const size = page.viewportSize()!;
  for (const [name, address, open] of checks) {
    await page.setViewportSize(size);
    await page.goto(address);
    await expect(page.getByRole("button", { name: name === "prompt" || name === "bull" ? "Record Nearest the Bull" : "Remove a Player" })).toBeVisible();
    await open();
    await expectNoViolations(page, `running a tournament's groups: ${name}`);
    await page.setViewportSize({ width: 320, height: 568 });
    const fits = () => page.evaluate(() => [document.documentElement, ...document.querySelectorAll("[role=alertdialog], [role=alertdialog] button")].every((element) => element.scrollWidth <= element.clientWidth));
    await expect.poll(fits, name).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`${name}-320.png`) });
  }
});

test("the screens for setting up a league", async ({ page, api }) => {
  await page.goto("/leagues/new");
  await page.getByRole("textbox", { name: "Code" }).fill("T-0000-0000-0000");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("That's a tournament code. This needs a league code.")).toBeVisible();
  await expectNoViolations(page, "new league: a tournament's code");
  await enterCode(page, LEAGUE_CODE);
  await page.getByRole("textbox", { name: "League name" }).fill("Eastwick Darts");
  await expect(page.getByText("That address is free")).toBeAttached();
  await expectNoViolations(page, "new league: details");
  await page.getByRole("textbox", { name: "Web address" }).fill("new");
  await expect(page.getByText(/is kept for Dartsy's own pages/)).toBeVisible();
  await expectNoViolations(page, "new league: an address it can't have");
  await page.getByRole("textbox", { name: "Web address" }).fill("eastwick");
  await page.getByRole("tab", { name: "4" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  const team = page.getByRole("textbox", { name: "Team name" });
  for (let division = 1; division <= 4; division++) {
    await page.getByRole("tab", { name: `Division ${division}` }).click();
    for (const name of [`Anchor ${division}`, `Bell ${division}`, `Bell ${division}`]) {
      await team.fill(name);
      await team.press("Enter");
    }
  }
  await expect(page.getByText("Bell 4 is already in Division 4")).toBeVisible();
  await expectNoViolations(page, "new league: teams");
  await page.getByRole("textbox", { name: "Division name (optional)" }).fill("Bronze");
  await expect(page.getByRole("tab", { name: "Bronze" })).toBeVisible();
  await expectNoViolations(page, "new league: a named division");
  await page.getByRole("button", { name: "Next" }).click();
  await expectNoViolations(page, "new league: format and points");
  await page.getByRole("switch", { name: "Same format for all divisions" }).click();
  await expect(page.getByRole("tablist", { name: "Division's format" })).toBeVisible();
  await expectNoViolations(page, "new league: a format for each division");
  await page.getByRole("switch", { name: "Same format for all divisions" }).click();
  await page.getByRole("button", { name: "Create League" }).click();
  await page.getByRole("button", { name: "Create a season" }).waitFor();
  await expectNoViolations(page, "a league with no season");
  await page.getByRole("button", { name: "Create a season" }).click();

  await page.getByRole("textbox", { name: "Season name" }).fill("Winter");
  await expectNoViolations(page, "new season: name");
  await page.getByRole("button", { name: "Next" }).click();
  await expectNoViolations(page, "new season: teams and format");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("Start date").fill("2020-01-01");
  await expect(page.getByText("Choose a date within a year of today")).toBeVisible();
  await expectNoViolations(page, "new season: start date");

  api.leagues = [fakeLeague({ seasons: [draftSeason([["2026-10-05", "Anchor", "Bell"], ["2026-10-05", "Crown", "Bell"], ["2026-09-28", "Crown", "Dolphin"]])] })];
  await page.goto(`/leagues/season/fixtures?id=${LEAGUE_ID}&season=${SEASON_ID}`);
  await expect(page.getByText("Bell plays twice on this date")).toBeVisible();
  await page.getByRole("button", { name: "Swap home and away: Crown v Dolphin" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await expectNoViolations(page, "the fixture editor");
  await page.getByRole("tab", { name: "League break" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("Christmas break");
  await expectNoViolations(page, "adding a break");
  await page.getByRole("button", { name: "Add break" }).click();
  await page.getByRole("button", { name: "Change Christmas break" }).click();
  await expectNoViolations(page, "changing a break");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Change Anchor v Bell" }).click();
  await expectNoViolations(page, "changing a fixture");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Move day: Mon 5 Oct 2026" }).click();
  await expectNoViolations(page, "moving a match day");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Go live" }).click();
  await expectNoViolations(page, "going live");
  await page.getByRole("button", { name: "Go Live" }).click();
  await expect(page.getByRole("button", { name: "Manage" })).toBeVisible();
  await page.goto(`/leagues/season/fixtures?id=${LEAGUE_ID}&season=${SEASON_ID}`);
  await expect(page.getByText(/^This season is live, so its matches can only change date/)).toBeVisible();
  await expectNoViolations(page, "a live season's fixtures");

  // The next season needs a code of its own.
  await page.goto(`/leagues/season/new?id=${LEAGUE_ID}`);
  await expect(page.getByText(/^Creating a season needs a code/)).toBeVisible();
  await expectNoViolations(page, "new season: code");

  await page.goto("/leagues/season/new?id=nobody");
  await expect(page.getByText(/^This league doesn't exist/)).toBeVisible();
  await expectNoViolations(page, "no such league");
});

/** A live season with a stat of each kind, matches to play, and one overdue. */
function leagueToFollow(change: Parameters<typeof fakeLeague>[0] = {}) {
  const season = draftSeason([["2026-10-05", "Anchor", "Bell"], ["2026-10-12", "Bell", "Crown"], ["2099-10-19", "Dolphin", "Anchor"]], { status: "live" });
  const who = { teamId: "t1", player: "Dave S" };
  season.divisions[0]!.freeWeeks = [
    { kind: "break", freeWeekId: "week-001", date: "2099-12-28", title: "Christmas break", description: "Back in January." },
    { kind: "team", freeWeekId: "week-002", date: "2099-10-19", teamId: "t2" },
    { kind: "break", freeWeekId: "week-003", date: "2026-10-06", title: "League singles", description: "" },
  ];
  season.divisions[0]!.results = {
    fixture1: fakeResult(7, 4, { oneEighties: [{ ...who, count: 2 }], checkouts: [{ ...who, score: 121 }], bestLegs: [{ ...who, darts: 15 }] }),
  };
  return fakeLeague({ description: "Monday nights.", seasons: [season], ...change });
}

async function checkLeagueTabs(page: Page, who: string) {
  await page.goto("/leagues/eastwick");
  await page.getByRole("button", { name: "View detail" }).click();
  await expectNoViolations(page, `a league's table, ${who}`);
  for (const [tab, shown] of [["Fixtures", "Overdue"], ["Results", "7 – 4"], ["Stats", "121"]] as const) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.getByText(shown, { exact: true })).toBeVisible();
    await expectNoViolations(page, `a league's ${tab}, ${who}`);
  }
}

test("following a league, and entering a result", async ({ page, api }) => {
  api.leagues = [leagueToFollow()];
  await page.goto("/leagues");
  await expect(page.getByRole("button", { name: /^Eastwick Darts/ })).toBeVisible();
  await expectNoViolations(page, "the leagues");
  await checkLeagueTabs(page, "for its administrator");

  await page.getByRole("tab", { name: "Results" }).click();
  await page.getByRole("button", { name: /change result/ }).click();
  await expectNoViolations(page, "changing a result");
  await page.getByRole("button", { name: "Add a high checkout" }).click();
  await page.getByRole("textbox", { name: "Checkout" }).fill("169");
  await expectNoViolations(page, "a checkout it can't have");
  await page.getByRole("button", { name: "Clear this result" }).click();
  await expectNoViolations(page, "clearing a result");
});

test("rearranging and postponing a match", async ({ page, api }) => {
  const league = leagueToFollow();
  league.seasons[0]!.divisions[0]!.fixtures[1]!.isPostponed = true;
  league.seasons[0]!.divisions[0]!.fixtures[2]!.venue = "Town Hall";
  api.leagues = [league];
  await page.goto("/leagues/eastwick?tab=fixtures");
  await expect(page.getByText("Postponed", { exact: true })).toBeVisible();
  await expectNoViolations(page, "a postponed match");
  await page.getByRole("button", { name: "Change date or venue: Dolphin v Anchor" }).click();
  await expectNoViolations(page, "rearranging a match");
  await page.getByRole("tab", { name: "Postpone" }).click();
  await expectNoViolations(page, "postponing a match");
  await page.getByRole("tab", { name: "Venue", exact: true }).click();
  await page.getByRole("tab", { name: "Neutral venue" }).click();
  await expectNoViolations(page, "moving a match to a neutral venue");
});

test("removing a team", async ({ page, api }) => {
  const league = leagueToFollow();
  league.seasons[0]!.divisions[0]!.removed = { t2: "void" };
  api.leagues = [league];
  await page.goto("/leagues/eastwick");
  await expect(page.getByText(/^Bell left during the season/)).toBeVisible();
  await expectNoViolations(page, "a table without a removed team");
  await page.getByRole("tab", { name: "Results" }).click();
  await expect(page.getByText("Void", { exact: true }).first()).toBeVisible();
  await expectNoViolations(page, "void results");
  for (const item of ["Remove a team", "Put a team back"]) {
    await page.getByRole("button", { name: "Manage" }).click();
    await page.getByRole("button", { name: item }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await expectNoViolations(page, item);
    await page.getByRole("button", { name: "Cancel" }).click();
  }
});

test("play-offs in a finished season", async ({ page, api }) => {
  const league = leagueToFollow();
  league.seasons[0]!.status = "complete";
  league.seasons[0]!.playOffs = [
    fakePlayOff("1/t1", "2/t1", { title: "Promotion" }),
    fakePlayOff("1/t2", "1/t3", { playOffId: "playoff2", result: fakeResult(7, 5) }),
  ];
  api.leagues = [league];
  await page.goto("/leagues/eastwick?tab=fixtures");
  await expect(page.getByRole("heading", { name: "Promotion" })).toBeVisible();
  await expectNoViolations(page, "a play-off to play");
  await page.getByRole("button", { name: "Add a play-off" }).click();
  await expect(page.getByRole("combobox", { name: "Home team" })).toBeEnabled();
  await expectNoViolations(page, "adding a play-off");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("tab", { name: "Results" }).click();
  await expect(page.getByRole("button", { name: /^7 – 5/ })).toBeVisible();
  await expectNoViolations(page, "a play-off's result");
  await page.getByRole("button", { name: /^Change Play-off/ }).click();
  await page.getByRole("button", { name: "Delete this play-off" }).click();
  await expectNoViolations(page, "deleting a play-off");
});

test("running a league", async ({ page, api }) => {
  api.leagues = [leagueToFollow({ others: [{ adminId: "a2", subject: "sub-bob", name: "Bob" }] })];
  await page.goto("/leagues/eastwick");
  const manage = async (item: string) => {
    await page.getByRole("button", { name: "Manage" }).click();
    await page.getByRole("button", { name: item }).click();
  };
  await page.getByRole("button", { name: "Manage" }).click();
  await expectNoViolations(page, "managing a league");
  await page.keyboard.press("Escape");
  await manage("Rename a team");
  await page.getByRole("textbox", { name: "New name" }).fill("Bell");
  await expectNoViolations(page, "renaming a team");
  await page.getByRole("button", { name: "Cancel" }).click();
  await manage("League details");
  await expectNoViolations(page, "a league's details");
  await page.getByRole("button", { name: "Cancel" }).click();
  await manage("Delete league");
  await expectNoViolations(page, "deleting a league");
  await page.getByRole("button", { name: "Cancel" }).click();
  await manage("Administrators");
  await page.getByRole("button", { name: "Invite an administrator" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expectNoViolations(page, "a new invitation");
  await page.getByRole("button", { name: "Done" }).click();
  await expectNoViolations(page, "a league's administrators");
});

test("an invitation to run a league", async ({ page, api }) => {
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const invitations = [{ invitationId: "i1", code: INVITATION_CODE, createdAt: new Date().toISOString(), expiresAt }];
  api.leagues = [leagueToFollow({ creatorSubject: "sub-bob", invitations })];
  await page.goto(`/leagues/join#${INVITATION_CODE}`);
  await expect(page.getByRole("heading", { name: "Help run Eastwick Darts" })).toBeVisible();
  await expectNoViolations(page, "an invitation");
});

test.describe("leagues, signed out", () => {
  test.use({ signedIn: false });

  test("a league's page, one that can't be seen, and an invitation", async ({ page, api }) => {
    api.leagues = [leagueToFollow()];
    await checkLeagueTabs(page, "signed out");
    await page.goto("/leagues/nobody");
    await expect(page.getByRole("button", { name: "Log in to check" })).toBeVisible();
    await expectNoViolations(page, "a league that isn't available");
    await page.goto(`/leagues/join#${INVITATION_CODE}`);
    await expect(page.getByRole("button", { name: "Log in or sign up" })).toBeVisible();
    await expectNoViolations(page, "an invitation, signed out");
  });
});

test("watching a match", async ({ page, api }) => {
  const cup = fakeTournament({ scoring: { startingScore: 301, boardCount: 1, liveViewing: true } });
  api.tournaments = [cup];
  startOnBoard(cup, 1, 0, "top");
  const attempt = Number(cup.played![0]!.matchId.split(":")[2]);
  saveVisits(cup, 1, 0, { attempt, legs: { top: 0, bottom: 0 }, seq: 1, starter: "top", visits: { top: [{ score: 60, dartsAtDouble: 0 }], bottom: [] } });
  await page.goto(`/tournament?id=${cup.tournamentId}`);
  await page.getByRole("button", { name: /Watch live$/ }).click();
  await expect(page.getByRole("region", { name: "Scores" }).getByText("241")).toBeVisible();
  await expectNoViolations(page, "the watch screen");
  await page.getByRole("switch", { name: "Dark mode" }).click();
  await expectNoViolations(page, "the watch screen, dark");

  await page.goto(`/tournament/watch?id=${cup.tournamentId}&match=2`);
  await expect(page.getByRole("heading", { name: "This match hasn't started yet" })).toBeVisible();
  await expectNoViolations(page, "a match not started yet");
});

test("board mode's screens", async ({ page, api }) => {
  const cup = fakeTournament({ scoring: { startingScore: 301, boardCount: 1 }, format: { kind: "fixed", bestOf: 1 } });
  api.tournaments = [cup];
  const check = (screen: string) => expectNoViolations(page, screen, "Dartsy Board");
  const title = (name: string) => page.getByRole("heading", { name });

  await page.goto("/board");
  await expect(title("This device isn't paired")).toBeVisible();
  await check("a device that isn't paired");
  // A new page each time: going to a link that differs only after the # stays on the same one.
  await page.goto("about:blank");
  await page.goto("/board#pair=used");
  await expect(title("This code can't be used")).toBeVisible();
  await check("a code that's been used");
  await page.goto("about:blank");
  await page.goto(`/board#pair=${api.offerPairing(cup, 1)}`);
  await expect(title("Ann v Bob")).toBeVisible();
  await check("a board's next match");
  await page.getByRole("button", { name: "Lock this device to its board" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await check("how to lock the device");
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Start Match" }).click();
  await expect(page.getByRole("alertdialog", { name: "Who throws first?" })).toBeVisible();
  await check("who throws first");
  await page.getByRole("button", { name: "Ann" }).click();
  await expect(page.getByRole("button", { name: "Enter score" })).toBeVisible();
  await check("scoring on a board");
  await winLegAsPlayer1(page);
  await page.getByRole("button", { name: "View Match Stats" }).click();
  await expect(page.getByRole("button", { name: "Next Match" })).toBeVisible();
  await check("a board's match stats");
  cup.schedule = { 1: { state: "held" } };
  await page.getByRole("button", { name: "Next Match" }).click();
  await expect(title("Waiting for the next match…")).toBeVisible();
  await check("a board waiting");
});