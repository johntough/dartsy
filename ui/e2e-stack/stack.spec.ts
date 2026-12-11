import type { Page } from "@playwright/test";
import { expect, openHome, startMatch, test, winLegAsPlayer1 } from "./fixtures";
import { STACK } from "./settings";

/*
 * The whole system, as it runs in AWS: the UI's production build, the gateway's JWT authorizer, match-engine,
 * DynamoDB, the match-completion queue and match-completion-service (docker-compose.yaml, with
 * docker-compose.e2e.yaml). What no other test covers: each service's real hand-off to the next. The final gate
 * before CI deploys anything.
 */

/** A lifetime stat's value: the dd after the dt that names it. */
const lifetimeStat = (page: Page, label: string) =>
  page.locator("dt", { hasText: new RegExp(`^${label.replace(/[()+]/g, "\\$&")}$`) }).locator("xpath=following-sibling::dd[1]");

test("a first sign-in registers the player from Cognito's profile", async ({ page, player }) => {
  await openHome(page);

  await expect(page.getByRole("button", { name: `${player.name}, Edit profile` })).toBeVisible();
});

test("a finished match is saved, and reaches the player's lifetime stats through the queue", async ({ page }) => {
  await openHome(page);
  await startMatch(page, "Local 2 Player Game");

  const finalSave = page.waitForResponse(
    (response) => response.url().startsWith(`${STACK.matchEngine}/match/local/`) && response.request().method() === "PUT",
  );
  await winLegAsPlayer1(page);
  expect((await finalSave).ok()).toBe(true);
  await page.getByRole("alertdialog", { name: /^Match won by / }).getByRole("button", { name: "View Match Stats" }).click();
  await page.getByRole("button", { name: "Back to Home" }).click();

  // match-engine queues the finished match; match-completion-service adds it to the stats a moment later.
  await expect(async () => {
    await page.getByRole("button", { name: "Lifetime Stats" }).click();
    try {
      await expect(lifetimeStat(page, "Games Played")).toHaveText("1", { timeout: 1_000 });
    } finally {
      await page.getByRole("button", { name: "Back" }).click();
    }
  }).toPass({ timeout: 30_000 });
  await page.getByRole("button", { name: "Lifetime Stats" }).click();
  await expect(lifetimeStat(page, "Games Won")).toHaveText("1 (100%)");
  await expect(lifetimeStat(page, "Highest Checkout")).toHaveText("121");
  // 180, then the 121 checkout: the 60 between them was player 2's.
  await expect(lifetimeStat(page, "Total Darts Thrown")).toHaveText("6");
  await expect(lifetimeStat(page, "180 Scores")).toHaveText("1");
  // Both visits were among the leg's first three: 301 in 6 darts.
  await expect(lifetimeStat(page, "First 9 Average")).toHaveText("150.50");
  // 121 in three darts: only the last was at a double, and it hit.
  await expect(lifetimeStat(page, "Checkout %")).toHaveText("100.0% (1/1)");
});

test("a refresh after a saved leg is checked against the server's copy, and carries on", async ({ page, player }) => {
  await openHome(page);
  await startMatch(page, "Local 2 Player Game", { legs: 3 });
  const legSave = page.waitForResponse(
    (response) => response.url().startsWith(`${STACK.matchEngine}/match/local/`) && response.request().method() === "PUT",
  );
  await winLegAsPlayer1(page);
  expect((await legSave).ok()).toBe(true);

  const restore = page.waitForResponse((response) => response.url().startsWith(`${STACK.matchEngine}/match/restore/`));
  await page.reload();

  expect((await restore).status()).toBe(200);
  await expect(page.getByLabel(new RegExp(`^${player.name} legs won:`))).toHaveText("1");
  await expect(page.getByRole("button", { name: "Enter score" })).toBeVisible();
});

test("a profile change is saved, and is there after a refresh", async ({ page }) => {
  await openHome(page);
  await page.getByRole("button", { name: /Edit profile$/ }).click();
  await page.getByRole("combobox", { name: "Location" }).click();
  await page.getByRole("option", { name: "🇮🇪 Ireland" }).click();
  const save = page.waitForResponse((response) => response.url() === `${STACK.matchEngine}/user/me/profile`);
  await page.getByRole("button", { name: "Save Profile" }).click();
  expect((await save).ok()).toBe(true);

  await page.reload();
  await page.getByRole("button", { name: /Edit profile$/ }).click();

  await expect(page.getByRole("combobox", { name: "Location" })).toHaveText(/Ireland/);
});

test("a finished Round the Board game is saved, and shown in the player's history as their personal best", async ({ page }) => {
  await openHome(page);
  await page.getByRole("button", { name: "Round The Board" }).click();
  const hit = page.getByRole("button", { name: "Hit", exact: true });
  for (let double = 1; double < 20; double++) await hit.click();

  const save = page.waitForResponse(
    (response) => response.url() === `${STACK.matchEngine}/practice/roundTheBoard` && response.request().method() === "POST",
  );
  await hit.click();

  expect((await save).status()).toBe(202);
  await expect(page.getByRole("button", { name: "Play Again" })).toBeEnabled();
  await expect(page.getByText("100.0%")).toBeVisible();

  // Through the queue and match-completion's Lambda into the table, then listed by match-engine: it arrives a moment
  // after the save, so open the history until it's there.
  await page.getByRole("button", { name: "Home" }).click();
  await expect(async () => {
    await page.getByRole("button", { name: "History", exact: true }).click();
    await page.getByRole("button", { name: "Round The Board History" }).click();
    try {
      // 20 darts can't be beaten, so it's the personal best: kept by the Lambda, read by match-engine, shown in green.
      await expect(page.getByRole("button", { name: /personal best 20 darts/ }).first()).toBeVisible({ timeout: 2_000 });
    } finally {
      // Back to the home screen whether or not it was there, ready for another go.
      if (await page.getByRole("button", { name: "Back", exact: true }).isVisible()) {
        await page.getByRole("button", { name: "Back", exact: true }).click();
        await page.getByRole("button", { name: "Back", exact: true }).click();
      }
    }
  }).toPass({ timeout: 30_000 });
});
