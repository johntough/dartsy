import type { Page } from "@playwright/test";
import { storeSession } from "../e2e/browser";
import { enter, expect, newPlayer, openHome, openTab, startMatch, test, winLegAsPlayer1 } from "./fixtures";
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

test("a tournament is stored and drawn by tournament-service, takes a result, and is found in the list", async ({ page, player }) => {
  // A venue of this run's own, so the list's group is this test's tournament alone.
  const venue = `Stack Venue ${player.name}`;
  await openHome(page);
  await openTab(page, "Tournaments");
  await page.getByRole("button", { name: "Create", exact: true }).click();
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
  await page.getByRole("button", { name: "Remove Dan" }).click();
  await name.fill("Eve");
  await name.press("Enter");
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(page.getByRole("list", { name: "Players (4)" }).getByText("Eve")).toBeVisible();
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

  await page.getByRole("button", { name: "Back to Tournaments" }).last().click();
  await page.getByRole("searchbox", { name: "Search venues" }).fill(venue);
  await page.getByRole("region", { name: "Venues found" }).getByRole("button", { name: new RegExp(`^${venue}`) }).click();
  await expect(page.getByRole("heading", { name: venue })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Stack Cup.*Live/ })).toBeVisible();
});

// The gate is tournament-service's, from the token's cognito:groups claim as the gateway's authorizer passes it on.
test("only a member of dartsy-live-viewing can make a tournament with live viewing", async ({ page, browser }) => {
  const body = (tournamentId: string) => ({
    tournamentId,
    name: "Live Cup",
    venueName: "Stack Live",
    startsAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    format: { kind: "fixed", bestOf: 3 },
    players: ["Ann", "Bob", "Cat", "Dan"],
    scoring: { startingScore: 501, boardCount: 2, liveViewing: true },
  });
  const signedIn = page.waitForRequest((sent) => sent.headers().authorization?.startsWith("Bearer ") ?? false);
  await openHome(page);
  const refused = await page.request.post(`${STACK.matchEngine}/tournaments`, {
    headers: { authorization: (await signedIn).headers().authorization! },
    data: body(crypto.randomUUID()),
  });
  expect(refused.status()).toBe(403);
  await openTab(page, "Tournaments");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Draw and scoring" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Draw, scoring & live viewing (reserved for admin users)" })).toBeDisabled();

  const context = await browser.newContext();
  await context.route(/^https:\/\/fonts\./, (route) => route.abort());
  await storeSession(context, await newPlayer(["dartsy-live-viewing"]));
  const member = await context.newPage();
  const memberSignedIn = member.waitForRequest((sent) => sent.headers().authorization?.startsWith("Bearer ") ?? false);
  await openHome(member);
  const created = await member.request.post(`${STACK.matchEngine}/tournaments`, {
    headers: { authorization: (await memberSignedIn).headers().authorization! },
    data: body(crypto.randomUUID()),
  });
  expect(created.status()).toBe(201);
  expect((await created.json()).scoring).toEqual({ startingScore: 501, boardCount: 2, liveViewing: true });
  await openTab(member, "Tournaments");
  await member.getByRole("button", { name: "Create", exact: true }).click();
  await expect(member.getByRole("tab", { name: "Draw, scoring & live viewing" })).toBeVisible();
  await context.close();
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
  await page.getByRole("button", { name: "Back to Tournament" }).last().click();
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
    await context.route(/^https:\/\/fonts\./, (route) => route.abort());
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
  await viewer.getByRole("button", { name: new RegExp(`^Final: .*${champion} 2.*View match$`) }).click();
  await viewer.getByRole("button", { name: "View Stats" }).click();
  await viewer.getByRole("button", { name: "Back to Tournament" }).last().click();
  await viewer.getByRole("button", { name: new RegExp(`${champion} wins!`) }).click();
  await expect(viewer.getByText("Highest Checkout")).toBeVisible();
  // Every match was scored in Dartsy, so there's none to say is missing.
  await expect(viewer.getByText(/^From \d of/)).toHaveCount(0);

  // None of it is in anyone's own stats.
  await openHome(page);
  await openTab(page, "Stats");
  await page.getByRole("button", { name: "Lifetime Stats" }).click();
  await expect(lifetimeStat(page, "Played")).toHaveText("0");
  await Promise.all([viewing.close(), ...devices.map((device) => device.context().close())]);
});
