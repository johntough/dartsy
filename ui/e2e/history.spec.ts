import { historyMatch } from "../src/test/fake-match-engine";
import { expect, openHome, test } from "./fixtures";

/*
 * The game history as a player uses it, on each device: from the header to a match, leg by leg, and back. What's
 * shown is tested in src/components/game-history-page.test.tsx.
 */

test("opens a past match from the header and shows it leg by leg", async ({ page, api }) => {
  api.history = [
    historyMatch("m2", "2026-12-10T18:30:00.000Z", { opponentIsBot: true }),
    historyMatch("m1", "2026-12-09T18:30:00.000Z"),
  ];
  await openHome(page);

  await page.getByRole("button", { name: "Game History" }).click();
  const matches = page.getByRole("list", { name: "Completed matches" }).getByRole("button");
  await expect(matches).toHaveCount(2);
  await expect(matches.first()).toContainText("Alice21Bob");
  await page.getByRole("list", { name: "Completed matches" }).screenshot({ path: test.info().outputPath("list.png") });

  await matches.first().click();
  await expect(page.getByText("Match Stats", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Bot")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("detail.png") });
  await expect(page.getByText("Match Stats", { exact: true })).toBeVisible();
  const leg1 = page.getByRole("table", { name: /^Leg 1:/ });
  // The darts beside the checkout, and what the loser had left, sit outside the table: still on screen on a phone.
  for (const badge of [leg1.getByLabel("checked out with 2 darts"), leg1.getByLabel("211 left")]) {
    await badge.scrollIntoViewIfNeeded();
    await expect(badge).toBeInViewport({ ratio: 1 });
  }
  await page.getByRole("heading", { name: "Leg 1" }).locator("../..").screenshot({ path: test.info().outputPath("leg-1.png") });

  await page.getByRole("button", { name: "Back to History" }).click();
  await expect(matches).toHaveCount(2);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start New Game" })).toBeVisible();
});

test("the in-match menu has no game history or lifetime stats", async ({ page }) => {
  await openHome(page);
  await page.getByRole("button", { name: "Start New Game" }).click();
  await page.getByRole("button", { name: "Local 2 Player Game" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Start Game" }).click();

  await page.getByRole("button", { name: "Menu" }).click();

  const menu = page.getByRole("dialog", { name: "Match menu" });
  await expect(menu.getByRole("button", { name: "Match Stats" })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Lifetime Stats" })).toHaveCount(0);
  await expect(menu.getByRole("button", { name: "Game History" })).toHaveCount(0);
});
