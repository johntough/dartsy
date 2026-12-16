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
      // Back to the home screen whether or not it was there, ready for another go. The history has a Back at the top
      // and the bottom: the first will do.
      const back = page.getByRole("button", { name: "Back", exact: true }).first();
      if (await back.isVisible()) {
        await back.click();
        await back.click();
      }
    }
  }).toPass({ timeout: 30_000 });
});

test("a tournament is drawn and stored by match-engine, takes a result, and is found in the list", async ({ page, player }) => {
  // A venue of this run's own, so the list's group is this test's tournament alone.
  const venue = `Stack Venue ${player.name}`;
  await openHome(page);
  await page.getByRole("button", { name: "Tournament Play" }).click();
  await page.getByRole("button", { name: "Create Tournament" }).click();
  await page.getByRole("textbox", { name: "Tournament name" }).fill("Stack Cup");
  await page.getByRole("combobox", { name: "Venue" }).fill(venue);
  await page.getByRole("combobox", { name: "Venue" }).press("Escape");
  await page.getByRole("button", { name: "Next" }).click();
  const name = page.getByRole("textbox", { name: "Player name" });
  for (const typed of ["Ann", "Bob", "Cat", "Dan"]) {
    await name.fill(typed);
    await name.press("Enter");
  }

  const create = page.waitForResponse(
    (response) => response.url() === `${STACK.matchEngine}/tournaments` && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Make Draw" }).click();
  expect((await create).status()).toBe(201);
  await expect(page).toHaveURL(/\/tournament\?id=[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Stack Cup" })).toBeVisible();

  // The draw is random: enter a walkover for whoever is first in the first semi-final.
  await page.getByRole("button", { name: /^Semi-finals: .* against .*\. Enter result$/ }).first().click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Walkover" }).first().click();
  const save = page.waitForResponse((response) => /\/tournaments\/[0-9a-f-]+\/matches\/0$/.test(response.url()));
  await dialog.getByRole("button", { name: "Save Result" }).click();
  expect((await save).status()).toBe(200);
  await expect(page.getByRole("button", { name: /^Semi-finals: \S+ W\/O, \S+ –\. Change result$/ })).toBeVisible();

  // Still there after a reload: it's stored, not just shown.
  await page.reload();
  await expect(page.getByRole("button", { name: /^Semi-finals: \S+ W\/O/ })).toBeVisible();

  await page.getByRole("button", { name: "Back to Tournaments" }).last().click();
  await page.getByRole("searchbox", { name: "Search venues or tournaments" }).fill(venue);
  await page.getByRole("region", { name: "Venues found" }).getByRole("button", { name: new RegExp(`^${venue}`) }).click();
  await expect(page.getByRole("heading", { name: venue })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Stack Cup.*Live/ })).toBeVisible();
});
