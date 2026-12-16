import { expect, openHome, openTab, test } from "./fixtures";

/*
 * Round the Board as a player uses it, on each device: from the Practice tab round all 20 doubles, with a refresh part
 * way, to the result. The rules are tested in src/lib/round-the-board.test.ts, the screens in src/app/app.test.tsx.
 */

test("goes round the board, survives a refresh, and is saved when double 20 is hit", async ({ page, api }) => {
  await openHome(page);
  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start Round The Board" }).click();

  const board = page.getByRole("img", { name: /^Dartboard/ });
  const hit = page.getByRole("button", { name: "Hit", exact: true });
  const miss = page.getByRole("button", { name: "Miss" });
  await expect(board).toHaveAccessibleName("Dartboard: aiming at double 1");
  // Board, counts and buttons all on screen at once, with no scrolling.
  for (const part of [board, hit, miss, page.getByRole("button", { name: "Undo" })]) {
    await expect(part).toBeInViewport({ ratio: 1 });
  }

  await miss.click();
  await miss.click();
  await hit.click();
  await hit.click();
  await expect(board).toHaveAccessibleName("Dartboard: aiming at double 3");
  await page.screenshot({ path: test.info().outputPath("playing.png") });

  // A refresh shows the game; and once away from it, Play offers it to resume.
  await page.reload();
  await expect(board).toHaveAccessibleName("Dartboard: aiming at double 3");
  await page.goBack();
  await openTab(page, "Play");
  await page.getByRole("button", { name: /^Resume Round the Board/ }).click();
  await expect(board).toHaveAccessibleName("Dartboard: aiming at double 3");

  for (let double = 3; double <= 20; double++) await hit.click();

  await expect(page.getByText("Round complete!")).toBeVisible();
  await expect(page.getByText(/^Finished in/)).toHaveText("Finished in 22 darts");
  await expect(page.getByText("90.9%")).toBeVisible();
  await expect(page.getByRole("button", { name: "Play Again" })).toBeEnabled();
  expect(api.roundTheBoardGames).toEqual([{ gameId: expect.any(String), dartsPerDouble: [3, ...Array(19).fill(1)] }]);
  await page.screenshot({ path: test.info().outputPath("result.png") });

  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "New Match" })).toBeVisible();
});

test("opens its history under Stats from the result, with the game just saved at the top", async ({ page }) => {
  await openHome(page);
  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start Round The Board" }).click();
  for (let double = 1; double <= 20; double++) await page.getByRole("button", { name: "Hit", exact: true }).click();
  await expect(page.getByRole("button", { name: "Play Again" })).toBeEnabled();

  await page.getByRole("button", { name: "View History" }).click();

  await expect(page).toHaveURL(/\/stats\/round-the-board$/);
  await expect(page.getByRole("link", { name: "Stats" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: /personal best 20 darts/ })).toBeVisible();
  // Back to where the game was opened from: it's gone, so not back to its result.
  await page.getByRole("button", { name: "Back", exact: true }).first().click();
  await expect(page.getByRole("button", { name: "Start Round The Board" })).toBeVisible();
});

test("shows the game so far from the menu, and returns to it", async ({ page }) => {
  await openHome(page);
  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start Round The Board" }).click();
  for (const dart of ["Miss", "Hit", "Hit", "Miss", "Miss"]) await page.getByRole("button", { name: dart, exact: true }).click();

  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "Game History" }).click();
  const rows = page.getByRole("table", { name: "Darts and success rate at each double" }).getByRole("row");
  await expect(rows).toHaveCount(4);
  await expect(rows.last()).toContainText("D3");
  await expect(rows.last()).toContainText("Throwing");
  await page.screenshot({ path: test.info().outputPath("game-so-far.png"), fullPage: true });

  await page.getByRole("button", { name: "Back to Game" }).click();
  await expect(page.getByText("Double 3", { exact: true })).toBeVisible();
});
