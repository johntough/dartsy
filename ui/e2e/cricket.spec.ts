import type { Page } from "@playwright/test";
import { expect, openHome, openTab, test } from "./fixtures";

/*
 * Cricket as a player uses it, on each device, against the real bot. The rules and the bot are tested in src/lib, the
 * screens in src/app/cricket.test.tsx.
 */

/** Taps a target on the board, then the bed that was hit. */
async function hit(page: Page, target: string, bed: string) {
  await page.getByRole("button", { name: new RegExp(`^${target}, `) }).click();
  await page.getByRole("dialog").getByRole("button", { name: new RegExp(`^${bed}`) }).click();
}

/** Waits for the bot's turn to be over: the player's first dart slot is waiting. */
const yourTurn = (page: Page) => expect(page.getByText("Dart 1")).toBeVisible({ timeout: 10_000 });

test("plays a game against the Beginner bot, by tapping the board, survives a refresh, and is won, saved and in its history", async ({
  page,
  api,
}) => {
  await openHome(page);
  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start Cricket" }).click();
  await page.getByRole("button", { name: /Beginner/ }).click();
  await page.screenshot({ path: test.info().outputPath("setup.png") });
  await page.getByRole("button", { name: "Start", exact: true }).click();

  // Everything on screen at once, with no scrolling.
  for (const name of [/^20, /, /^15, /, /^Bull, /]) await expect(page.getByRole("button", { name })).toBeInViewport();
  for (const name of ["Undo", "Miss"]) await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("table", { name: "Scoreboard" })).toBeInViewport({ ratio: 1 });

  await hit(page, "20", "Treble");
  await page.getByRole("button", { name: /^19, / }).click();
  await expect(page.getByRole("dialog", { name: "19: single, double or treble?" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("choice.png") });
  await page.getByRole("dialog").getByRole("button", { name: /^Treble/ }).click();
  await hit(page, "18", "Treble");
  await expect(page.getByText("Throwing…")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("bot-throwing.png") });
  await yourTurn(page);
  await page.screenshot({ path: test.info().outputPath("playing.png") });

  await page.reload();
  // Your three closed, whatever the bot threw (the real bot: a different visit every game).
  await yourTurn(page);
  await expect(page.getByRole("table", { name: "Scoreboard" }).getByRole("row").nth(1)).toContainText(/^You.*closed.*closed.*closed.*no marks/);
  await hit(page, "17", "Treble");
  await hit(page, "16", "Treble");
  await hit(page, "15", "Treble");
  await yourTurn(page);
  await hit(page, "Bull", "Bullseye");
  await hit(page, "Bull", "Outer bull");
  const question = page.getByRole("alertdialog", { name: "Outer bull?" });
  await expect(question).toContainText("wins the game");
  await question.getByRole("button", { name: "Win the game" }).click();

  await expect(page.getByText("You won")).toBeVisible();
  await expect(page.getByRole("button", { name: "Play Again" })).toBeEnabled();
  expect(api.cricketGames).toEqual([expect.objectContaining({ botLevel: 1, firstThrower: "player" })]);
  await page.screenshot({ path: test.info().outputPath("result.png") });

  await page.getByRole("button", { name: "View History" }).click();
  await expect(page).toHaveURL(/\/stats\/cricket$/);
  await expect(page.getByRole("button", { name: /personal best/ })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("history.png") });
  await page.getByRole("button", { name: /personal best/ }).click();
  await expect(page.getByRole("table").getByRole("row")).toHaveCount(4);
});

test("enters darts by keyboard, and takes back the bot's visit with Undo", async ({ page }) => {
  await openHome(page);
  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start Cricket" }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();

  await page.getByRole("button", { name: "20, 0 of 3 marks" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog").getByRole("button", { name: /^Single/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("button", { name: "20, 0 of 3 marks" })).toBeFocused();
  await page.keyboard.press("Enter");
  // Not Tab: in WebKit it skips buttons, as Safari does by default.
  await page.getByRole("dialog").getByRole("button", { name: /^Double/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "20, 2 of 3 marks" })).toBeVisible();

  await page.getByRole("button", { name: "Miss", exact: true }).click();
  await page.getByRole("button", { name: "Miss", exact: true }).click();
  await yourTurn(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Dart 3")).toBeVisible();
  await expect(page.locator('[data-dot="bot"]')).toHaveCount(0);
});
