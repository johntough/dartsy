import { historyMatch, roundTheBoardHistoryGame } from "../src/test/fake-match-engine";
import { expect, openHome, openTab, test } from "./fixtures";

/*
 * The histories as a player uses them, on each device: from the Stats tab to a match, leg by leg, or from the Practice
 * tab to a Round the Board game, double by double, and back. What's shown is tested in src/components/game-history-page.test.tsx
 * and round-the-board-history-page.test.tsx.
 */

// The names above a match's stats, as a player sees them. Whether they fit depends on the font: these test browsers
// have no Inter (no network), and CI's Linux draws a wider one, so fitting is checked by hand, not here.
test("names both players above a match's stats", async ({ page, api }) => {
  const match = historyMatch("m2", "2026-12-10T18:30:00.000Z", { opponentIsBot: true });
  api.history = [{ ...match, player: { ...match.player, name: "John Tough" }, opponent: { ...match.opponent, name: "Bot (Level 7)" } }];
  await page.goto("/stats/matches");
  await page.getByRole("list", { name: "Completed matches" }).getByRole("button").first().click();

  // The summary's, not the legs' column headings.
  for (const name of ["John Tough", "Bot (Level 7)"]) {
    await expect(page.getByText(name, { exact: true }).and(page.locator("p"))).toBeVisible();
  }
});

test("opens a past match from the Stats tab and shows it leg by leg", async ({ page, api }) => {
  api.history = [
    historyMatch("m2", "2026-12-10T18:30:00.000Z", { opponentIsBot: true }),
    historyMatch("m1", "2026-12-09T18:30:00.000Z"),
  ];
  await openHome(page);

  await openTab(page, "Stats");
  await page.getByRole("button", { name: "Match History" }).click();
  const matches = page.getByRole("list", { name: "Completed matches" }).getByRole("button");
  await expect(matches).toHaveCount(2);
  await expect(matches.first()).toContainText("Alice21Bob");
  await page.getByRole("list", { name: "Completed matches" }).screenshot({ path: test.info().outputPath("list.png") });

  await matches.first().click();
  await expect(page.getByText("Match Stats", { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("detail.png") });
  await expect(page.getByText("Match Stats", { exact: true })).toBeVisible();
  const leg1 = page.getByRole("table", { name: /^Leg 1:/ });
  // What the loser had left sits beside their last visit: still on screen on a phone.
  const left = leg1.getByText("211 left");
  await left.scrollIntoViewIfNeeded();
  await expect(left).toBeInViewport({ ratio: 1 });
  await page.getByRole("heading", { name: "Leg 1" }).locator("../..").screenshot({ path: test.info().outputPath("leg-1.png") });

  // The Back at the bottom, beneath the legs.
  await page.getByRole("button", { name: "Back to History" }).last().click();
  await expect(matches).toHaveCount(2);
  // And with the browser's own Back, which a phone's gesture is.
  await matches.first().click();
  await expect(page.getByRole("heading", { name: "Leg 1" })).toBeVisible();
  await page.goBack();
  await expect(matches).toHaveCount(2);
  // A refresh stays on the match.
  await matches.first().click();
  await expect(page.getByRole("heading", { name: "Leg 1" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Leg 1" })).toBeVisible();
  await page.getByRole("button", { name: "Back to History" }).last().click();
  await expect(matches).toHaveCount(2);
  // The Back at the top of the list, reached without scrolling past it.
  await page.getByRole("button", { name: "Back", exact: true }).first().click();
  await expect(page.getByRole("button", { name: "Lifetime Stats" })).toBeVisible();
  await expect(page).toHaveURL(/\/stats$/);
});

test("opens a past Round the Board game from the Stats tab and shows every double", async ({ page, api }) => {
  api.roundTheBoardHistory = [
    roundTheBoardHistoryGame("g2", "2026-12-10T18:30:00.000Z"),
    roundTheBoardHistoryGame("g1", "2026-12-09T18:30:00.000Z", Array(20).fill(5)),
  ];
  await openHome(page);

  await openTab(page, "Stats");
  await page.getByRole("button", { name: "Round The Board History" }).click();
  const games = page.getByRole("list", { name: "Finished games" }).getByRole("button");
  await expect(games).toHaveCount(2);
  await expect(games.first()).toContainText("81 darts");
  await expect(games.first()).toContainText("24.7%");
  await page.screenshot({ path: test.info().outputPath("round-the-board-list.png") });

  await games.nth(1).click();
  const doubles = page.getByRole("table", { name: "Darts and success rate at each double" });
  await expect(doubles.getByRole("row")).toHaveCount(21);
  // The last double is on the page, beneath the others: a vertical list, scrolled to on a phone.
  const d20 = doubles.getByRole("row", { name: /D20/ });
  await d20.scrollIntoViewIfNeeded();
  await expect(d20).toContainText("20.0%");
  await page.screenshot({ path: test.info().outputPath("round-the-board-game.png"), fullPage: true });

  // The Back at the top, above the 20 doubles.
  await page.getByRole("button", { name: "Back to History" }).first().click();
  await expect(games).toHaveCount(2);
});

test("the in-match menu has no history or lifetime stats", async ({ page }) => {
  await openHome(page);
  await page.getByRole("button", { name: "New Match" }).click();
  await page.getByRole("button", { name: "Someone here" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Start Game" }).click();

  await page.getByRole("button", { name: "Menu" }).click();

  const menu = page.getByRole("dialog", { name: "Match menu" });
  await expect(menu.getByRole("button", { name: "Match Stats" })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Lifetime Stats" })).toHaveCount(0);
  await expect(menu.getByRole("button", { name: /History/ })).toHaveCount(0);
});
