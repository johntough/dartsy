import type { Page } from "@playwright/test";
import { storeSession } from "../e2e/browser";
import { enter, enterCode, expect, newCode, newPlayer, openHome, openTab, startMatch, test, winLegAsPlayer1 } from "./fixtures";
import { formatDate } from "../src/lib/fixtures";
import { dateLimits } from "../src/lib/tournament-time";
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
  await startMatch(page, "Someone here");

  const finalSave = page.waitForResponse(
    (response) => response.url().startsWith(`${STACK.matchEngine}/match/local/`) && response.request().method() === "PUT",
  );
  await winLegAsPlayer1(page);
  expect((await finalSave).ok()).toBe(true);
  await page.getByRole("alertdialog", { name: /^Match won by / }).getByRole("button", { name: "View Match Stats" }).click();
  await page.getByRole("button", { name: "Back to Home" }).click();

  // match-engine queues the finished match; match-completion-service adds it to the stats a moment later. Lifetime
  // stats load each time they're opened.
  await expect(async () => {
    await openTab(page, "Play");
    await openTab(page, "Stats");
    await page.getByRole("button", { name: "Lifetime Stats" }).click();
    await expect(lifetimeStat(page, "Played")).toHaveText("1", { timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await expect(lifetimeStat(page, "Won")).toHaveText("1 (100%)");
  await expect(lifetimeStat(page, "Highest checkout")).toHaveText("121");
  // 180, then the 121 checkout: the 60 between them was player 2's.
  await expect(lifetimeStat(page, "Darts thrown")).toHaveText("6");
  await expect(lifetimeStat(page, "180s")).toHaveText("1");
  // Both visits were among the leg's first three: 301 in 6 darts.
  await expect(lifetimeStat(page, "First 9 average")).toHaveText("150.50");
  // 121 in three darts: only the last was at a double, and it hit.
  await expect(lifetimeStat(page, "Checkout %")).toHaveText("100.0%");
  await expect(lifetimeStat(page, "Doubles hit")).toHaveText("1 of 1");
});

test("a refresh after a saved leg is checked against the server's copy, and carries on", async ({ page, player }) => {
  await openHome(page);
  await startMatch(page, "Someone here", { legs: 3 });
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

test("a deleted account is gone, with its history and sign-in, and the player's name off their tournament", async ({ page, player }) => {
  await openHome(page);
  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start Bob's 27" }).click();
  for (let round = 1; round <= 21; round++) await page.getByRole("button", { name: "3 hits" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Finish" }).click();
  await expect(page.getByRole("button", { name: "Play Again" })).toBeEnabled();
  const asPlayer = (method: string, path: string) =>
    fetch(`${STACK.matchEngine}${path}`, { method, headers: { authorization: `Bearer ${player.accessToken}` } });
  // And a tournament they've created, which others can still see afterwards.
  const tournamentId = crypto.randomUUID();
  const created = await fetch(`${STACK.matchEngine}/tournaments`, {
    method: "POST",
    headers: { authorization: `Bearer ${player.accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({
      tournamentId,
      name: "Friday Knockout",
      venueName: "The Crown",
      startsAt: new Date(Date.now() + 86_400_000).toISOString(),
      format: { kind: "fixed", bestOf: 5 },
      players: ["Ann", "Bob", "Cat", "Dan"],
      code: await newCode("tournament"),
    }),
  });
  expect(created.status).toBe(201);
  const games = async () => ((await (await asPlayer("GET", "/practice/bobs27/history")).json()) as { games: unknown[] }).games;
  await expect.poll(async () => (await games()).length, { timeout: 30_000 }).toBe(1);

  await openHome(page);
  await page.getByRole("button", { name: /Edit profile$/ }).click();
  await page.getByRole("button", { name: "Delete Account" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Delete Your Account?" });
  await dialog.getByRole("textbox").fill("delete");
  const deletion = page.waitForResponse((response) => response.request().method() === "DELETE");
  await dialog.getByRole("button", { name: "Delete Account" }).click();

  expect((await deletion).status()).toBe(204);
  await expect(page.getByRole("heading", { name: "Welcome to Dartsy" })).toBeVisible();
  // The token still passes the gateway until it expires, but there's nothing left, and no sign-in to register again.
  expect((await asPlayer("GET", "/user/me")).status).toBe(404);
  expect(await games()).toEqual([]);
  expect((await asPlayer("PUT", "/user/me")).status).toBe(500);
  const other = await newPlayer();
  const seen = await fetch(`${STACK.matchEngine}/tournaments/${tournamentId}`, { headers: { authorization: `Bearer ${other.accessToken}` } });
  expect(await seen.json()).toMatchObject({ name: "Friday Knockout", creatorName: "Deleted player" });
});

test("a finished Round the Board game is saved, and shown in the player's history as their personal best", async ({ page }) => {
  await openHome(page);
  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start Round The Board" }).click();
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
  await page.getByRole("button", { name: "View History" }).click();
  await expect(async () => {
    // Stats' first screen (tapping the tab showing goes there), then the history afresh each time.
    await openTab(page, "Stats");
    await page.getByRole("button", { name: "Round The Board History" }).click();
    // 20 darts can't be beaten, so it's the personal best: kept by the Lambda, read by match-engine, shown in green.
    await expect(page.getByRole("button", { name: /personal best 20 darts/ }).first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
});

test("a finished Bob's 27 game is saved through the same queue, and shown in its own history", async ({ page }) => {
  await openHome(page);
  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start Bob's 27" }).click();
  for (let round = 1; round <= 21; round++) await page.getByRole("button", { name: "3 hits" }).click();
  const save = page.waitForResponse(
    (response) => response.url() === `${STACK.matchEngine}/practice/bobs27` && response.request().method() === "POST",
  );
  await page.getByRole("alertdialog").getByRole("button", { name: "Finish" }).click();

  expect((await save).status()).toBe(202);
  await expect(page.getByText("Elite")).toBeVisible();
  await expect(page.getByRole("button", { name: "Play Again" })).toBeEnabled();

  // As for Round the Board: it arrives a moment after the save.
  await page.getByRole("button", { name: "View History" }).click();
  await expect(async () => {
    await openTab(page, "Stats");
    await page.getByRole("button", { name: "Bob's 27 History" }).click();
    await expect(page.getByRole("button", { name: /personal best 1437/ }).first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
});

test("a finished 121 Finish game is saved through the same queue, and shown in its own history", async ({ page }) => {
  await openHome(page);
  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start 121 Finish" }).click();
  for (const result of ["Missed", "Within 6", "3 darts"]) await page.getByRole("button", { name: result }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  const save = page.waitForResponse(
    (response) => response.url() === `${STACK.matchEngine}/practice/finish121` && response.request().method() === "POST",
  );
  await page.getByRole("alertdialog").getByRole("button", { name: "Finish" }).click();

  expect((await save).status()).toBe(202);
  await expect(page.getByRole("button", { name: "Play Again" })).toBeEnabled();

  // As for Round the Board: it arrives a moment after the save.
  await page.getByRole("button", { name: "View History" }).click();
  await expect(async () => {
    await openTab(page, "Stats");
    await page.getByRole("button", { name: "121 Finish History" }).click();
    await expect(page.getByRole("button", { name: /personal best ?122 ?3 attempts/ }).first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
});

test("a finished Cricket game against the bot is saved through the same queue, and shown in its own history", async ({ page }) => {
  await openHome(page);
  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start Cricket" }).click();
  await page.getByRole("button", { name: /Beginner/ }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  const hit = async (target: string, bed: string) => {
    await page.getByRole("button", { name: new RegExp(`^${target}, `) }).click();
    await page.getByRole("dialog").getByRole("button", { name: new RegExp(`^${bed}`) }).click();
  };
  // Every target closed in three visits, the real bot throwing in between (too few darts for a Beginner to win).
  for (const visit of [["20", "19", "18"], ["17", "16", "15"]]) {
    await expect(page.getByText("Dart 1")).toBeVisible({ timeout: 10_000 });
    for (const target of visit) await hit(target, "Treble");
  }
  await expect(page.getByText("Dart 1")).toBeVisible({ timeout: 10_000 });
  await hit("Bull", "Bullseye");
  await hit("Bull", "Outer bull");
  const save = page.waitForResponse(
    (response) => response.url() === `${STACK.matchEngine}/practice/cricket` && response.request().method() === "POST",
  );
  await page.getByRole("alertdialog").getByRole("button", { name: "Win the game" }).click();

  expect((await save).status()).toBe(202);
  await expect(page.getByRole("button", { name: "Play Again" })).toBeEnabled();

  // As for Round the Board: it arrives a moment after the save. 21 marks in 8 darts: 7.88 marks per round.
  await page.getByRole("button", { name: "View History" }).click();
  await expect(async () => {
    await openTab(page, "Stats");
    await page.getByRole("button", { name: "Cricket History" }).click();
    await expect(page.getByRole("button", { name: /personal best.*Won.*7\.88/ }).first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
});

test("a tournament is stored and drawn by tournament-service, takes a result from an invited administrator, and is found in the list", async ({ page, player, browser }) => {
  // A venue of this run's own, so the list's group is this test's tournament alone.
  const venue = `Stack Venue ${player.name}`;
  await openHome(page);
  await openTab(page, "Tournaments");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await enterCode(page, await newCode("tournament"));
  await page.getByRole("textbox", { name: "Tournament name" }).fill("Stack Cup");
  await page.getByRole("combobox", { name: "Venue" }).fill(venue);
  await page.getByRole("combobox", { name: "Venue" }).press("Escape");
  // This morning: it's live once it's drawn.
  await page.getByLabel("Date").fill(dateLimits(new Date()).min);
  await page.getByLabel("Time").fill("00:00");
  await page.getByRole("button", { name: "Next" }).click();
  const name = page.getByRole("textbox", { name: "Player name" });
  for (const typed of ["Ann", "Bob", "Cat", "Dan"]) {
    await name.fill(typed);
    await name.press("Enter");
  }

  const create = page.waitForResponse(
    (response) => response.url() === `${STACK.matchEngine}/tournaments` && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Create Tournament" }).click();
  expect((await create).status()).toBe(201);
  await expect(page).toHaveURL(/\/tournament\?id=[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Stack Cup" })).toBeVisible();

  // Not drawn yet: listed under Upcoming, then changed, then drawn.
  await page.getByRole("button", { name: "Back to Tournaments" }).last().click();
  await page.getByRole("tab", { name: "Upcoming" }).click();
  await page.getByRole("region", { name: venue }).getByRole("button", { name: /^Stack Cup.*Upcoming/ }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("textbox", { name: "Maximum players" }).fill("8");
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await page.getByRole("button", { name: "Players", exact: true }).click();
  await expect(page.getByText("4 of 8 places taken")).toBeVisible();
  await page.getByRole("button", { name: "Remove Dan" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("3 of 8 places taken")).toBeVisible();
  await name.fill("Eve");
  await name.press("Enter");
  await expect(page.getByText("4 of 8 places taken")).toBeVisible();
  await page.getByRole("button", { name: "Back to the Tournament" }).last().click();
  await expect(page.getByRole("list", { name: "Confirmed (4)" }).getByText("Eve")).toBeVisible();
  const draw = page.waitForResponse((response) => /\/tournaments\/[0-9a-f-]+\/draw$/.test(response.url()) && response.request().method() === "POST");
  await page.getByRole("button", { name: "Make the Draw" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Make the Draw" }).click();
  expect((await draw).status()).toBe(200);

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

  // An invitation: its first user becomes an administrator, and corrects the result. It works once.
  await page.getByRole("button", { name: "Administrators" }).click();
  await page.getByRole("button", { name: "Invite an administrator" }).click();
  const link = await page.getByText(/\/tournaments\/join#[0-9a-f-]{36}\.[\w-]{43}$/).textContent();
  await page.getByRole("button", { name: "Done" }).click();
  const openAs = async (who: Awaited<ReturnType<typeof newPlayer>>) => {
    const context = await browser.newContext();
    await storeSession(context, who);
    const opened = await context.newPage();
    await opened.goto(link!);
    return opened;
  };
  const helper = await openAs(await newPlayer());
  await helper.getByRole("button", { name: "Become an administrator" }).click();
  await helper.getByRole("button", { name: /^Semi-finals: \S+ W\/O/ }).click();
  await helper.getByRole("alertdialog").getByRole("button", { name: "Walkover" }).last().click();
  await helper.getByRole("alertdialog").getByRole("button", { name: "Save Result" }).click();
  await expect(helper.getByRole("button", { name: /^Semi-finals: \S+ –, \S+ W\/O\. Change result$/ })).toBeVisible();
  const third = await openAs(await newPlayer());
  await expect(third.getByText("This invitation can't be used")).toBeVisible();
  for (const other of [helper, third]) await other.context().close();
  await page.getByRole("button", { name: "Back to the Tournament" }).last().click();

  await page.getByRole("button", { name: "Back to Tournaments" }).last().click();
  await page.getByRole("searchbox", { name: "Search venues" }).fill(venue);
  await page.getByRole("region", { name: "Venues found" }).getByRole("button", { name: new RegExp(`^${venue}`) }).click();
  await expect(page.getByRole("heading", { name: venue })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Stack Cup.*Live/ })).toBeVisible();
});

test("players register for a tournament, one from its reserve list, are emailed unless they turn that off, and are confirmed and drawn", async ({ page, browser }) => {
  await openHome(page);
  await page.goto("/tournaments/new");
  await enterCode(page, await newCode("tournament"));
  await page.getByRole("textbox", { name: "Tournament name" }).fill("Stack Open");
  await page.getByRole("combobox", { name: "Venue" }).fill("The Stack");
  await page.getByRole("combobox", { name: "Venue" }).press("Escape");
  await page.getByLabel("Date").fill(dateLimits(new Date()).min);
  await page.getByLabel("Time").fill("00:00");
  await page.getByRole("textbox", { name: "Maximum players" }).fill("4");
  await page.getByRole("button", { name: "Next" }).click();
  const name = page.getByRole("textbox", { name: "Player name" });
  for (const typed of ["Ann", "Bob", "Cat"]) {
    await name.fill(typed);
    await name.press("Enter");
  }
  await page.getByRole("button", { name: "Create Tournament" }).click();
  await expect(page).toHaveURL(/\/tournament\?id=[0-9a-f-]{36}$/);

  const openAs = async (who: Awaited<ReturnType<typeof newPlayer>>) => {
    const context = await browser.newContext();
    await storeSession(context, who);
    const opened = await context.newPage();
    await opened.goto(page.url());
    return opened;
  };
  const register = async (player: Page, offer: string, as: string) => {
    await player.getByRole("button", { name: offer, exact: true }).click();
    const dialog = player.getByRole("alertdialog");
    await dialog.getByRole("button", { name: "Edit Name" }).click();
    await dialog.getByRole("textbox", { name: "Your name" }).fill(as);
    await dialog.getByRole("button", { name: /^(Register|Join)$/ }).click();
  };
  /** The subjects of the emails a player has been sent, once there are as many as this. */
  const emailsTo = async ({ email }: { email: string }, count: number): Promise<{ subject: string; text: string; html: string }[]> => {
    const read = async () => (await fetch(`${STACK.fakeSes}/e2e/emails?to=${encodeURIComponent(email)}`)).json() as Promise<{ subject: string; text: string; html: string }[]>;
    await expect.poll(async () => (await read()).length, { timeout: 30_000 }).toBe(count);
    return read();
  };
  const [danPlayer, evePlayer] = [await newPlayer(), await newPlayer()];
  const [dan, eve] = [await openAs(danPlayer), await openAs(evePlayer)];
  await register(dan, "Register", "Dan");
  await expect(dan.getByText("You're registered as Dan")).toBeVisible();
  await eve.reload();
  await register(eve, "Join the Reserve List", "Eve");
  await expect(eve.getByText("You're on the reserve list, 1 of 1")).toBeVisible();

  // Dan's place goes to Eve.
  await dan.getByRole("button", { name: "Withdraw" }).click();
  await dan.getByRole("alertdialog").getByRole("button", { name: "Withdraw" }).click();
  await expect(dan.getByRole("button", { name: "Join the Reserve List" })).toBeVisible();
  await eve.reload();
  await expect(eve.getByText("You're registered as Eve")).toBeVisible();

  // Through the queue, to each player's own address: what happened to them, in order, with a link that opens it.
  const toEve = await emailsTo(evePlayer, 2);
  expect(toEve.map(({ subject }) => subject)).toEqual(["You're on the reserve list for Stack Open", "You have a place in Stack Open"]);
  expect(toEve[1]!.text).toContain(page.url());
  expect((await emailsTo(danPlayer, 1)).map(({ subject }) => subject)).toEqual(["You're registered for Stack Open"]);

  // The logo, which the site serves to anyone's email app.
  const logo = await fetch(toEve[1]!.html.match(/<img src="([^"]+)"/)![1]!);
  expect([logo.status, logo.headers.get("content-type")]).toEqual([200, "image/png"]);

  // Dan turns them off, where the emails link to, so hears nothing of what comes next.
  const profile = toEve[1]!.text.split("\n").at(-1)!;
  await dan.goto(profile);
  await dan.getByRole("switch", { name: "Tournament emails" }).click();
  await expect(dan.getByRole("switch", { name: "Tournament emails" })).not.toBeChecked();
  await dan.reload();
  await expect(dan.getByRole("switch", { name: "Tournament emails" })).not.toBeChecked();
  await dan.goto(page.url());
  await register(dan, "Join the Reserve List", "Dan");
  await expect(dan.getByText("You're on the reserve list, 1 of 1")).toBeVisible();
  await eve.goto("/tournaments?tab=upcoming");
  await expect(eve.getByRole("button", { name: /^Stack Open.*Registered/ })).toBeVisible();

  await page.getByRole("button", { name: "Players", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select all" }).check();
  await page.getByRole("button", { name: /^Confirm \d+ Registration/ }).click();
  await page.getByRole("button", { name: "Back to the Tournament" }).last().click();
  await expect(page.getByRole("list", { name: "Confirmed (4)" }).getByText("Eve")).toBeVisible();
  await page.getByRole("button", { name: "Make the Draw" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Make the Draw" }).click();
  await expect(page.getByRole("region", { name: "Semi-finals" })).toBeVisible();
  // Long since handled, as they go in order of arrival: still just the one.
  expect((await emailsTo(danPlayer, 1)).length).toBe(1);

  await eve.goto(page.url());
  await expect(eve.getByRole("button", { name: /^Semi-finals: .*Eve/ }).or(eve.getByText("Eve", { exact: true })).first()).toBeVisible();
  await expect(eve.getByRole("region", { name: "Your registration" })).toBeHidden();
  for (const other of [dan, eve]) await other.context().close();
});

test("a league and its first season are stored by league-service, scheduled, taken live, and run with an invited administrator", async ({ page, player, browser }) => {
  // This run's own, as addresses are unique for good.
  const address = `stack-${player.sub.slice(0, 8)}`;
  const code = await newCode("league");
  await openHome(page);
  await page.goto("/leagues/new");
  await enterCode(page, code);
  await page.getByRole("textbox", { name: "League name" }).fill("Stack League");
  await page.getByRole("textbox", { name: "Web address" }).fill(address);
  await expect(page.getByText("That address is free")).toBeAttached();
  await page.getByRole("button", { name: "Next" }).click();
  const team = page.getByRole("textbox", { name: "Team name" });
  for (const name of ["Anchor", "Bell", "Crown"]) {
    await team.fill(name);
    await team.press("Enter");
  }
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Create League" }).click();
  await page.getByRole("button", { name: "Create a season" }).click();

  await page.getByRole("textbox", { name: "Season name" }).fill("First");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  const today = dateLimits(new Date()).min;
  await page.getByLabel("Start date").fill(today);
  await page.getByRole("button", { name: "Create Season" }).click();

  await expect(page.getByRole("heading", { name: "First Fixtures" })).toBeVisible();
  await page.getByRole("combobox", { name: "Home team" }).selectOption("Anchor");
  await page.getByRole("combobox", { name: "Away team" }).selectOption("Crown");
  await page.getByRole("button", { name: "Add fixture" }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft Saved", { exact: true })).toBeVisible();
  // Still there after a reload: it's stored, not just kept on the device.
  await page.reload();
  await expect(page.getByRole("region", { name: formatDate(today) }).getByRole("listitem")).toHaveText(/Anchor v Crown/);
  await expect(page.getByRole("button", { name: "Save draft" })).toBeDisabled();
  await page.getByRole("button", { name: "Go live" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Go Live" }).click();
  await expect(page.getByRole("combobox", { name: "Season" })).toContainText("First · Live");

  // An invitation: its first user becomes an administrator, and enters a result.
  await page.goto(`/leagues/${address}/administrators`);
  await page.getByRole("button", { name: "Invite an administrator" }).click();
  const link = await page.getByText(/\/leagues\/join#[\w-]{43}$/).textContent();
  const openAs = async (who?: Awaited<ReturnType<typeof newPlayer>>) => {
    const context = await browser.newContext();
    if (who !== undefined) await storeSession(context, who);
    return context.newPage();
  };
  const helper = await openAs(await newPlayer());
  await helper.goto(link!);
  await helper.getByRole("button", { name: "Become an administrator" }).click();
  await helper.getByRole("tab", { name: "Fixtures" }).click();
  await helper.getByRole("button", { name: "Enter result: Anchor v Crown" }).click();
  await helper.getByRole("textbox", { name: "Anchor's games" }).fill("7");
  await helper.getByRole("button", { name: "Add 180s" }).click();
  await helper.getByRole("textbox", { name: "Player" }).fill("Dave S");
  await helper.getByRole("button", { name: "Add", exact: true }).click();
  await helper.getByRole("button", { name: "Save Result" }).click();
  await helper.getByRole("tab", { name: "Results" }).click();
  await expect(helper.getByRole("button", { name: "7 – 0, change result: Anchor v Crown" })).toBeVisible();

  // It works once.
  const third = await openAs(await newPlayer());
  await third.goto(link!);
  await expect(third.getByText("This invitation can't be used")).toBeVisible();

  // And anyone with the league's link can follow it, without signing in.
  const visitor = await openAs();
  await visitor.goto(`/leagues/${address}?tab=stats`);
  await expect(visitor.getByRole("region", { name: "Most 180s" })).toContainText("Dave S");
  for (const other of [helper, third, visitor]) await other.context().close();

  // The code made one league: it's refused now. The league's address is taken, by anyone.
  await page.goto("/leagues/new");
  await enterCode(page, code);
  await expect(page.getByText("This code can't be used. Check it, or ask for a new one.")).toBeVisible();
  await enterCode(page, await newCode("league"));
  await page.getByRole("textbox", { name: "Web address" }).fill(address);
  await expect(page.getByText("That address is taken")).toBeVisible();
});

// The gate is tournament-service's, in the same transaction as the create.
test("a code makes one tournament, with live viewing if it's chosen, and no more", async ({ page }) => {
  const signedIn = page.waitForRequest((sent) => sent.headers().authorization?.startsWith("Bearer ") ?? false);
  await openHome(page);
  const headers = { authorization: (await signedIn).headers().authorization! };
  const code = await newCode("tournament");
  const check = async () => (await page.request.post(`${STACK.matchEngine}/tournament-codes/check`, { headers, data: { code } })).status();
  const create = (tournamentId: string, using = code) =>
    page.request.post(`${STACK.matchEngine}/tournaments`, {
      headers,
      data: {
        tournamentId,
        name: "Code Cup",
        venueName: "Stack Codes",
        startsAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        format: { kind: "fixed", bestOf: 3 },
        players: ["Ann", "Bob", "Cat", "Dan"],
        scoring: { startingScore: 501, boardCount: 2, liveViewing: true },
        code: using,
      },
    });

  expect(await check()).toBe(204);
  const tournamentId = crypto.randomUUID();
  expect((await create(tournamentId, "T-0000-0000-0000")).status()).toBe(403);
  const created = await create(tournamentId);
  expect(created.status()).toBe(201);
  expect((await created.json()).scoring).toEqual({ startingScore: 501, boardCount: 2, liveViewing: true });
  // Resent, as when the answer was lost; then for another.
  expect((await create(tournamentId)).status()).toBe(201);
  expect((await create(crypto.randomUUID())).status()).toBe(403);
  expect(await check()).toBe(404);
});

// The device's side is through the API here, to see what each request is let through to do: the gateway lets a device
// through without a sign-in, to a function that checks it, and its token opens its own board and nothing else.
test("a device's token scores its board and opens nothing else, until its organiser unpairs it", async ({ page, request }) => {
  const signedIn = page.waitForRequest((sent) => sent.headers().authorization?.startsWith("Bearer ") ?? false);
  await openHome(page);
  const organiser = { authorization: (await signedIn).headers().authorization! };
  const call = async (method: string, path: string, headers: Record<string, string>, data?: unknown) =>
    request.fetch(`${STACK.matchEngine}${path}`, { method, headers, ...(data !== undefined && { data }) });

  const tournamentId = crypto.randomUUID();
  const tournament = `/tournaments/${tournamentId}`;
  const created = await call("POST", "/tournaments", organiser, {
    tournamentId,
    name: "Board Cup",
    venueName: "Stack Boards",
    startsAt: new Date().toISOString(),
    format: { kind: "fixed", bestOf: 1 },
    players: ["Ann", "Bob", "Cat", "Dan"],
    code: await newCode("tournament"),
    scoring: { startingScore: 501, boardCount: 1 },
  });
  expect(created.status()).toBe(201);
  expect((await call("POST", `${tournament}/draw`, organiser, { expectedVersion: 1 })).status()).toBe(200);
  const { pairing } = await (await call("POST", `${tournament}/boards/1/pairing`, organiser)).json();

  expect((await call("GET", "/board", {})).status()).toBe(401);
  expect((await call("GET", "/board", organiser)).status()).toBe(401);
  const { token } = await (await call("POST", "/boards/pair", {}, { pairing })).json();
  expect((await call("POST", "/boards/pair", {}, { pairing })).status()).toBe(401);
  const device = { authorization: `Board ${token}` };
  expect((await call("GET", tournament, device)).status()).toBe(401);
  expect(await (await call("GET", "/board", device)).json()).toMatchObject({ state: "next", match: { matchIndex: 0 } });

  const { matchState } = await (await call("POST", "/board/matches/0/start", device, { firstThrower: "top" })).json();
  const winner = { legsWon: 1, highestCheckout: 141, bestLeg: 9, oneHundredAndEightyCount: 2, oneHundredAndFortyCount: 1, totalMatchScore: 501, totalMatchDartsThrown: 9 };
  const played = {
    ...matchState,
    matchStatus: "COMPLETED",
    initiatorUserMatchState: { ...matchState.initiatorUserMatchState, ...winner },
    challengedUserMatchState: { ...matchState.challengedUserMatchState, totalMatchScore: 120, totalMatchDartsThrown: 6 },
    legs: [{ starter: "initiator", winner: "initiator", checkoutDarts: 3, initiator: [180, 180, 141], challenged: [60, 60] }],
  };
  expect((await call("PUT", "/board/matches/0", device, played)).status()).toBe(204);

  const bracket = await (await call("GET", tournament, organiser)).json();
  expect(bracket.rounds[0].matches[0]).toMatchObject({ result: { top: 1, bottom: 0 }, hasStats: true });
  expect(await (await call("GET", `${tournament}/matches/0/stats`, organiser)).json()).toMatchObject({ won: true, legs: [{}] });
  expect(await (await call("GET", "/board", device)).json()).toMatchObject({ state: "next", match: { matchIndex: 1 } });

  // Its organiser sees the device, the match's stats, where the next match is, and can make a code for another device.
  await page.goto(`/tournament?id=${tournamentId}`);
  await expect(page.getByText("Paired. Seen just now")).toBeVisible();
  await page.getByRole("button", { name: /^Semi-finals: \S+ 1, \S+ 0\. View match$/ }).click();
  await page.getByRole("button", { name: "View Stats" }).click();
  await page.getByRole("button", { name: "Back to Tournament", exact: true }).last().click();
  await page.getByRole("button", { name: /Waiting on Board 1\. View match$/ }).click();
  await page.getByRole("button", { name: "Put on Hold" }).click();
  await expect(page.getByRole("button", { name: /On hold\. View match$/ })).toBeVisible();
  await page.getByRole("button", { name: "Re-pair Board 1" }).click();
  await expect(page.getByRole("img", { name: "QR code to pair Board 1" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Unpair Board 1" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Unpair" }).click();
  await expect(page.getByText("Not paired")).toBeVisible();
  expect((await call("GET", "/board", device)).status()).toBe(401);

  expect((await call("DELETE", tournament, organiser)).status()).toBe(204);
  expect((await call("GET", tournament, organiser)).status()).toBe(404);
});

/** Wins a best of 3 from 301, 2-0, for the player who threw first. The other starts the second leg. */
async function winMatch(device: Page): Promise<void> {
  await winLegAsPlayer1(device);
  await enter(device, 60);
  await winLegAsPlayer1(device);
}

test("a tournament scored on two boards, from its draw to its winner's stats", async ({ page, browser }) => {
  test.slow();
  const open = async () => {
    const context = await browser.newContext();
    return context;
  };
  const signedIn = page.waitForRequest((sent) => sent.headers().authorization?.startsWith("Bearer ") ?? false);
  await openHome(page);
  const authorization = (await signedIn).headers().authorization!;
  const tournamentId = crypto.randomUUID();
  const created = await page.request.post(`${STACK.matchEngine}/tournaments`, {
    headers: { authorization },
    data: {
      tournamentId,
      name: "Two Board Cup",
      venueName: "Stack Boards",
      startsAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      format: { kind: "fixed", bestOf: 3 },
      players: ["Ann", "Bob", "Cat", "Dan"],
      code: await newCode("tournament"),
      scoring: { startingScore: 301, boardCount: 2 },
    },
  });
  expect(created.status()).toBe(201);

  // Someone else sees who's playing, and can't make the draw.
  const viewing = await open();
  await storeSession(viewing, await newPlayer());
  const viewer = await viewing.newPage();
  await viewer.goto(`/tournament?id=${tournamentId}`);
  await expect(viewer.getByText("The draw hasn't been made yet.")).toBeVisible();
  await expect(viewer.getByRole("button", { name: "Make the Draw" })).toHaveCount(0);

  // Two devices, each in a browser of its own that nobody has signed in on, open the link in their board's QR code.
  await page.goto(`/tournament?id=${tournamentId}`);
  const pair = async (board: number) => {
    const made = page.waitForResponse((response) => response.url().endsWith(`/boards/${board}/pairing`) && response.request().method() === "POST");
    await page.getByRole("button", { name: `Pair Board ${board}` }).click();
    const { pairing } = await (await made).json();
    const device = await (await open()).newPage();
    await device.goto(`/board#pair=${pairing}`);
    await expect(device.getByRole("heading", { name: "The draw hasn't been made yet" })).toBeVisible();
    await expect(page.getByRole("heading", { name: `Board ${board} is Paired` })).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();
    return device;
  };
  const devices = [await pair(1), await pair(2)];

  await page.getByRole("button", { name: "Make the Draw" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Make the Draw" }).click();
  await expect(page.getByText("Waiting · Board 2")).toBeVisible();

  /** Starts the match a board is showing, and gives the name of the player on top, who throws first. */
  const start = async (device: Page) => {
    await device.reload();
    const names = await device.getByRole("heading", { name: / v / }).innerText();
    const top = names.split("\n")[0]!.trim();
    await device.getByRole("button", { name: "Start Match" }).click();
    await device.getByRole("button", { name: top, exact: true }).click();
    await expect(device.getByRole("button", { name: "Enter score" })).toBeVisible();
    return top;
  };
  const finish = async (device: Page, winner: string) => {
    await device.getByRole("alertdialog", { name: `Match won by ${winner}!` }).getByRole("button").click();
    await device.getByRole("button", { name: "Next Match" }).click();
  };

  const winners = [await start(devices[0]!), await start(devices[1]!)];
  await winLegAsPlayer1(devices[0]!);
  // The viewer's page has the leg the next time it's loaded.
  await expect(async () => {
    await viewer.reload();
await expect(viewer.getByLabel(new RegExp(`${winners[0]} 1, \\S+ 0.*Live`))).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await enter(devices[0]!, 60);
  await winLegAsPlayer1(devices[0]!);
  // Both boards finish at about the same time.
  await winMatch(devices[1]!);
  await Promise.all([finish(devices[0]!, winners[0]!), finish(devices[1]!, winners[1]!)]);

  // The final goes to the lower board, and the other has nothing left.
  await expect(devices[0]!.getByText("Final · Best of 3 · 301")).toBeVisible({ timeout: 15_000 });
  await expect(devices[1]!.getByRole("heading", { name: "All games complete on this board" })).toBeVisible({ timeout: 15_000 });
  const champion = await start(devices[0]!);
  await winMatch(devices[0]!);
  await finish(devices[0]!, champion);
  await expect(devices[0]!.getByRole("heading", { name: "All games complete on this board" })).toBeVisible();

  // The viewer opens a match's stats, and the winner's for the whole tournament.
  await viewer.reload();
  await viewer.getByRole("button", { name: new RegExp(`^Final: .*${champion} 2.*View stats$`) }).click();
  await viewer.getByRole("button", { name: "Back to Tournament", exact: true }).last().click();
  await viewer.getByRole("button", { name: new RegExp(`${champion} wins!`) }).click();
  await expect(viewer.getByText("Highest checkout")).toBeVisible();
  // Every match was scored in Dartsy, so there's none to say is missing.
  await expect(viewer.getByText(/^From \d of/)).toHaveCount(0);
  await expect(viewer.getByRole("region", { name: "Matches" }).getByText(/^\d+\.\d\d avg/).first()).toBeVisible();

  // None of it is in anyone's own stats.
  await openHome(page);
  await openTab(page, "Stats");
  await page.getByRole("button", { name: "Lifetime Stats" }).click();
  await expect(lifetimeStat(page, "Played")).toHaveText("0");
  await Promise.all([viewing.close(), ...devices.map((device) => device.context().close())]);
});

// Live viewing as its services run it (specs/tournament-live-viewing.md), but for the Event API, which the stack has
// no stand-in for: the watch screen reads the match every 2 seconds instead (D14). Each visit a device sends is kept by
// tournament-service in DynamoDB, read back by a viewer, and carried on from by a second device paired mid-leg (D18).
test("a live-viewing match watched visit by visit, through a device that takes over mid-leg", async ({ page, browser }) => {
  test.slow();
  const open = async () => {
    const context = await browser.newContext();
    return context;
  };
  const running = await open();
  await storeSession(running, await newPlayer());
  const organiser = await running.newPage();
  const signedIn = organiser.waitForRequest((sent) => sent.headers().authorization?.startsWith("Bearer ") ?? false);
  await openHome(organiser);
  const tournamentId = crypto.randomUUID();
  const created = await organiser.request.post(`${STACK.matchEngine}/tournaments`, {
    headers: { authorization: (await signedIn).headers().authorization! },
    data: {
      tournamentId,
      name: "Live Cup",
      venueName: "Stack Live",
      startsAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      format: { kind: "fixed", bestOf: 3 },
      players: ["Ann", "Bob", "Cat", "Dan"],
      code: await newCode("tournament"),
      scoring: { startingScore: 301, boardCount: 1, liveViewing: true },
    },
  });
  expect(created.status()).toBe(201);

  await organiser.goto(`/tournament?id=${tournamentId}`);
  /** Pairs a device, in a browser of its own, to the board, in place of any paired before. */
  const pair = async (label: string) => {
    const made = organiser.waitForResponse((response) => response.url().endsWith("/boards/1/pairing") && response.request().method() === "POST");
    await organiser.getByRole("button", { name: label }).click();
    const { pairing } = await (await made).json();
    const device = await (await open()).newPage();
    await device.goto(`/board#pair=${pairing}`);
    await expect(organiser.getByRole("heading", { name: "Board 1 is Paired" })).toBeVisible();
    await organiser.getByRole("button", { name: "Done" }).click();
    return device;
  };
  const first = await pair("Pair Board 1");
  await organiser.getByRole("button", { name: "Make the Draw" }).click();
  await organiser.getByRole("alertdialog").getByRole("button", { name: "Make the Draw" }).click();
  await expect(organiser.getByText("Waiting · Board 1")).toBeVisible();

  // The board starts its match, whoever is on top throwing first, and scores a visit a side.
  await first.reload();
  // "Ann", "v" and "Bob", a line each.
  const lines = (await first.getByRole("heading", { name: / v / }).innerText()).split("\n").map((line) => line.trim());
  const [top, bottom] = [lines[0]!, lines.at(-1)!];
  await first.getByRole("button", { name: "Start Match" }).click();
  await first.getByRole("button", { name: top, exact: true }).click();
  await enter(first, 60);

  // Anyone signed in watches it from the bracket.
  await page.goto(`/tournament?id=${tournamentId}`);
  const watch = page.getByRole("button", { name: /Live on Board 1\. Watch live$/ });
  await expect(async () => {
    await page.reload();
    await expect(watch).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await watch.click();
  await expect(page.getByText("Board 1 · Semi-finals")).toBeVisible();
  const scores = page.getByRole("region", { name: "Scores" });
  await expect(scores.getByText("241")).toBeVisible();
  await expect(page.getByRole("button", { name: "Enter score" })).toHaveCount(0);
  await enter(first, 45);
  await expect(scores.getByText("256")).toBeVisible();

  // Another device takes over the board, and carries on from the last visit.
  const second = await pair("Re-pair Board 1");
  const taken = second.getByRole("region", { name: "Scores" });
  await expect(taken.getByText("241")).toBeVisible();
  await expect(taken.getByText("256")).toBeVisible();
  await enter(second, 100);
  await expect(scores.getByText("141")).toBeVisible();
  await enter(second, 26);
  await expect(scores.getByText("230")).toBeVisible();

  // It wins the leg, which the viewer sees from the leg-end save.
  await enter(second, 141);
  await second.getByRole("alertdialog", { name: "Checkout Successful!" }).getByRole("button", { name: "3 Darts" }).click();
  await expect(page.getByLabel(`${top} legs won: 1`)).toBeVisible();
  await expect(scores.getByText("301")).toHaveCount(2);
  await expect(page.getByLabel(`${bottom} legs won: 0`)).toBeVisible();

  await page.getByRole("button", { name: "Bracket" }).click();
  await expect(page).toHaveURL(new RegExp(`/tournament\\?id=${tournamentId}$`));
  await Promise.all([running.close(), first.context().close(), second.context().close()]);
});

// The whole of a tournament with groups (spec: group-tournaments): made and drawn on screen, with one match scored by a
// device and the rest entered through the API, as every change has its own test elsewhere.
test("a tournament with groups goes from its creation to its champion, and can be followed without signing in", async ({ page, request, browser }) => {
  const signedIn = page.waitForRequest((sent) => sent.headers().authorization?.startsWith("Bearer ") ?? false);
  await openHome(page);
  const organiser = { authorization: (await signedIn).headers().authorization! };
  const call = async (method: string, path: string, headers: Record<string, string>, data?: unknown) =>
    request.fetch(`${STACK.matchEngine}${path}`, { method, headers, ...(data !== undefined && { data }) });

  await page.goto("/tournaments/new");
  await enterCode(page, await newCode("tournament"));
  await page.getByRole("radio", { name: "Groups, then knockout" }).check();
  await page.getByRole("textbox", { name: "Tournament name" }).fill("Group Cup");
  await page.getByRole("combobox", { name: "Venue" }).fill("Stack Groups");
  await page.getByRole("combobox", { name: "Venue" }).press("Escape");
  await page.getByLabel("Date").fill(dateLimits(new Date()).min);
  await page.getByLabel("Time").fill("00:00");
  // Best of 1 throughout.
  for (const stage of ["Group matches", "Knockout matches"]) await page.getByRole("slider", { name: `${stage}: best of` }).press("Home");
  await page.getByRole("button", { name: "Next" }).click();
  const name = page.getByRole("textbox", { name: "Player name" });
  for (const typed of ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"]) {
    await name.fill(typed);
    await name.press("Enter");
  }
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Create Tournament" }).click();
  await expect(page).toHaveURL(/\/tournament\?id=[0-9a-f-]{36}$/);
  await expect(page.getByRole("button", { name: "Make the Draw" })).toBeDisabled();

  const id = new URL(page.url()).searchParams.get("id")!;
  const tournament = `/tournaments/${id}`;
  const devices: Record<string, string>[] = [];
  for (const board of [1, 2]) {
    const { pairing } = await (await call("POST", `${tournament}/boards/${board}/pairing`, organiser)).json();
    const { token } = await (await call("POST", "/boards/pair", {}, { pairing })).json();
    devices.push({ authorization: `Board ${token}` });
  }
  expect((await call("GET", `/public${tournament}`, {})).status()).toBe(404);
  await page.reload();
  await page.getByRole("button", { name: "Make the Draw" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Make the Draw" }).click();
  await expect(page.getByRole("table", { name: "Group 2" })).toBeVisible();

  // Someone who isn't signed in follows it, and is asked to log in to watch the match that's started.
  const [device] = devices as [Record<string, string>];
  const { match } = await (await call("GET", "/board", device)).json();
  const { matchState } = await (await call("POST", `/board/matches/${match.matchIndex}/start`, device, { firstThrower: "top" })).json();
  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(`/tournament?id=${id}&tab=now`);
  await visitor.getByRole("button", { name: /Live on Board 1\. View match$/ }).click();
  await expect(visitor.getByRole("button", { name: "Log in to Watch Live" })).toBeVisible();
  const winner = { legsWon: 1, highestCheckout: 141, bestLeg: 9, oneHundredAndEightyCount: 2, oneHundredAndFortyCount: 1, totalMatchScore: 501, totalMatchDartsThrown: 9 };
  const played = {
    ...matchState,
    matchStatus: "COMPLETED",
    initiatorUserMatchState: { ...matchState.initiatorUserMatchState, ...winner },
    challengedUserMatchState: { ...matchState.challengedUserMatchState, totalMatchScore: 120, totalMatchDartsThrown: 6 },
    legs: [{ starter: "initiator", winner: "initiator", checkoutDarts: 3, initiator: [180, 180, 141], challenged: [60, 60] }],
  };
  expect((await call("PUT", `/board/matches/${match.matchIndex}`, device, played)).status()).toBe(204);
  expect(await (await call("GET", `/public${tournament}/matches/${match.matchIndex}/stats`, {})).json()).toMatchObject({ won: true, legs: [{}] });

  // The rest by hand. Whoever is named first wins, so each group finishes in the order it was drawn.
  const read = async () => (await call("GET", tournament, organiser)).json();
  const change = async (method: string, path: string, data: object) => {
    const response = await call(method, `${tournament}${path}`, organiser, { ...data, expectedVersion: (await read()).version });
    expect(response.status(), `${method} ${path}`).toBe(200);
    return response.json();
  };
  type Match = { index: number; state: string };
  const play = async (matches: Match[]) => {
    for (const { index } of matches.filter(({ state }) => state === "ready")) await change("PUT", `/matches/${index}`, { result: { top: 1, bottom: 0 } });
  };
  const [one, two] = (await read()).groupStage.groups;
  await play(two.matches);
  // Group 2's board is free, so it takes one of Group 1's; and one of Group 1 goes home.
  // Nobody can be on two boards, so it's a match between the two who aren't in Group 1's next one.
  type Placed = Match & { top: string; bottom: string; schedule: { state: string } | null };
  const groupOne = async (): Promise<Placed[]> => (await read()).groupStage.groups[0].matches;
  await play((await groupOne()).filter(({ schedule }) => schedule?.state === "waiting"));
  const matches = await groupOne();
  const next = matches.find(({ schedule }) => schedule?.state === "waiting")!;
  const waiting = matches.find(({ state, top, bottom }) => state === "ready" && ![top, bottom].some((player) => [next.top, next.bottom].includes(player)))!;
  const moved = await change("PUT", `/matches/${waiting.index}/schedule`, { to: { board: 2 } });
  expect(moved.groupStage.groups[0].matches.find(({ index }: Match) => index === waiting.index).schedule).toEqual({ state: "waiting", board: 2 });
  const last = Math.max(...one.table.map(({ seat }: { seat: number }) => seat));
  expect((await change("DELETE", `/players/${last}`, {})).groupStage.groups[0].removed).toHaveLength(1);
  await play((await read()).groupStage.groups[0].matches);

  const knockout = await read();
  expect(knockout.rounds.map(({ matches }: { matches: Match[] }) => matches.length)).toEqual([2, 1]);
  await play(knockout.rounds[0].matches);
  await play((await read()).rounds[1].matches);
  const { champion } = await read();
  expect(champion).toBeTruthy();
  await visitor.goto(`/tournament?id=${id}`);
  await expect(visitor.getByRole("button", { name: new RegExp(`${champion} wins!`) })).toBeVisible();
  // The winner's own link opens for them too.
  await visitor.goto(`/tournament?id=${id}&view=winner`);
  await expect(visitor.getByRole("heading", { level: 2, name: champion })).toBeVisible();
  await expect(visitor.getByText("Matches won")).toBeVisible();

  // Made private on screen, it's gone for them at once.
  await page.reload();
  await page.getByRole("switch", { name: "Anyone with the link can view" }).click();
  await expect(page.getByText("Only signed-in Dartsy players can see this tournament.")).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByRole("heading", { name: "A Dartsy Tournament" })).toBeVisible();
  await context.close();
});
