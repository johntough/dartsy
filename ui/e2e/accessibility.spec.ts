import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { historyMatch, roundTheBoardHistoryGame } from "../src/test/fake-match-engine";
import { enter, expect, openHome, test } from "./fixtures";

/*
 * axe's automated checks (WCAG 2.1 A and AA) on each screen. They catch what can be checked by machine (names, roles,
 * contrast, structure), about a third of what matters; the rest needs a person with a screen reader.
 */

async function expectNoViolations(page: Page, screen: string) {
  // Midway through a fade-in, text is too faint to pass: check what's left once it settles. Looping animations (a
  // pulse) never finish, so they're left out.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((animation) => animation.playState !== "running" || animation.effect?.getTiming().iterations === Infinity),
  );
  const { violations } = await new AxeBuilder({ page })
    // Without this, axe fetches the page's stylesheets itself, which the CSP blocks (and the test counts). Before
    // withTags: options() replaces the options withTags sets.
    .options({ preload: false })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  const summary = serious.flatMap((v) =>
    v.nodes.map((n) => `${v.impact} ${v.id}: ${n.target.join(" ")}: ${n.failureSummary?.replace(/\s+/g, " ")} ${n.html}`),
  );
  // Soft: one run reports every screen's problems.
  expect.soft(summary, `axe on ${screen}`).toEqual([]);
}

test.describe("signed out", () => {
  test.use({ signedIn: false });

  test("the welcome screen", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Please log in to start playing.")).toBeVisible();
    await expectNoViolations(page, "the welcome screen");
  });
});

test("the home, setup, game, match stats, lifetime stats and profile screens", async ({ page }) => {
  await openHome(page);
  await expectNoViolations(page, "home");

  await page.getByRole("button", { name: "Play N01" }).click();
  await expectNoViolations(page, "setup: opponent");
  await page.getByRole("button", { name: "Local 2 Player Game" }).click();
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
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "Match Stats" }).click();
  await expectNoViolations(page, "match stats");
  await page.getByRole("button", { name: "Back to Game" }).click();
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "End Game" }).click();
  await page.getByRole("button", { name: "End game" }).click();

  await page.getByRole("button", { name: "Lifetime Stats" }).click();
  await expect(page.getByText("Your all-time performance overview.")).toBeVisible();
  await expectNoViolations(page, "lifetime stats");
  await page.getByRole("button", { name: "Back" }).click();

  await page.getByRole("button", { name: "Edit profile" }).click();
  await expectNoViolations(page, "profile");
});

test("the game history screens", async ({ page, api }) => {
  api.history = [
    historyMatch("m2", "2026-12-10T18:30:00.000Z"),
    historyMatch("m1", "2026-12-09T18:30:00.000Z", { won: false }),
  ];
  await openHome(page);

  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.getByRole("button", { name: "Game History" })).toBeVisible();
  await expectNoViolations(page, "history menu");
  await page.getByRole("button", { name: "Game History" }).click();
  await expect(page.getByText("vs Bob").first()).toBeVisible();
  await expectNoViolations(page, "game history");

  await page.getByRole("button", { name: /Won 2–1/ }).click();
  await expect(page.getByRole("heading", { name: "Leg 3" })).toBeVisible();
  await expectNoViolations(page, "a match from the history");
});

test("the Round the Board history screens", async ({ page, api }) => {
  api.roundTheBoardHistory = [roundTheBoardHistoryGame("g1", "2026-12-10T18:30:00.000Z")];
  await openHome(page);

  await page.getByRole("button", { name: "History", exact: true }).click();
  await page.getByRole("button", { name: "Round The Board History" }).click();
  await expect(page.getByRole("button", { name: /81 darts/ })).toBeVisible();
  await expectNoViolations(page, "Round the Board history");

  await page.getByRole("button", { name: /81 darts/ }).click();
  await expect(page.getByRole("table", { name: "Darts and success rate at each double" })).toBeVisible();
  await expectNoViolations(page, "a Round the Board game from the history");
});

test("the Round the Board screens", async ({ page }) => {
  await openHome(page);

  await page.getByRole("button", { name: "Round The Board" }).click();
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
