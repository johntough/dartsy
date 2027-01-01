import { dateLimits } from "../src/lib/tournament-time";
import { historyMatch, TOURNAMENT_CODE } from "../src/test/fake-match-engine";
import { groupResults, groupsTournament } from "../src/test/fake-groups";
import { registrant } from "../src/test/fake-registrations";
import { fakeTournament, fillBoards, saveVisits, startOnBoard, tournamentInvitationCode, undrawnTournament } from "../src/test/fake-tournaments";
import { answer, CORS, enterCode, expect, openHome, openTab, test, tokens } from "./fixtures";
import { APP_URL, COGNITO } from "./settings";

/*
 * Tournaments as players use them, on each device: making one, entering results through to a champion, finding it in
 * the list, and opening a shared link, signed in or not. What each screen shows is tested in src/components/
 * tournament-*.test.tsx; the rules in match-engine.
 */

const ID = "00000000-0000-4000-8000-0000000000b0";

test("creates a tournament, makes its draw, enters its results to a champion, and finds it in the list", async ({ page, api }) => {
  // Another tournament at the same venue, typed differently, to be grouped with it.
  api.tournaments = [fakeTournament({ tournamentId: ID, name: "Last Week", venueName: "The Rose & Crown", startsAt: "2026-12-01T19:00:00.000Z", results: [{ walkover: "top" }, { walkover: "top" }, { walkover: "top" }] })];
  await openHome(page);

  await openTab(page, "Tournaments");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Code" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("code.png") });
  await enterCode(page, TOURNAMENT_CODE);
  await page.getByRole("textbox", { name: "Tournament name" }).fill("Friday Cup");
  await page.getByRole("combobox", { name: "Venue" }).fill("rose");
  await page.getByRole("option", { name: "The Rose & Crown" }).click();
  // Today, so that it's live once it's drawn.
  await page.getByLabel("Date").fill(dateLimits(new Date()).min);
  await page.getByLabel("Time").fill("00:00");
  await page.screenshot({ path: test.info().outputPath("details.png") });
  await page.getByRole("button", { name: "Next" }).click();

  // On the device's keyboard: Enter adds each name and keeps the keyboard up.
  const player = page.getByRole("textbox", { name: "Player name" });
  for (const typed of ["Ann", "Bob", "Cat", "Dan", "Eve"]) {
    await player.pressSequentially(typed);
    await player.press("Enter");
  }
  await expect(player).toBeFocused();
  await expect(page.getByText(/^5 players, of up to 32/)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("players.png") });
  await page.getByRole("button", { name: "Create Tournament" }).click();

  // Its own page: a summary until the draw is made.
  await expect(page).toHaveURL(/\/tournament\?id=[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Friday Cup" })).toBeVisible();
  await expect(page.getByText("The draw hasn't been made yet.")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("summary.png") });

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("textbox", { name: "Maximum players" }).fill("16");
  await expect(page.getByRole("button", { name: "Save Changes" })).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath("edit.png") });
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();

  // Someone drops out, and there's a late entry. The phone's Back returns to the tournament.
  await page.getByRole("button", { name: "Players", exact: true }).click();
  await expect(page.getByText("5 of 16 places taken")).toBeVisible();
  await page.getByRole("button", { name: "Remove Eve" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("4 of 16 places taken")).toBeVisible();
  await player.fill("Evie");
  await player.press("Enter");
  await expect(page.getByRole("list", { name: "Confirmed" }).getByText("Evie")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("list", { name: "Confirmed (5)" }).getByText("Evie")).toBeVisible();

  // The draw: 5 players in a bracket of 8, so 3 byes.
  await page.getByRole("button", { name: "Make the Draw" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Make the Draw" }).click();
  const quarters = page.getByRole("region", { name: "Quarter-finals" });
  await expect(quarters.getByText("Bye")).toHaveCount(3);
  await page.screenshot({ path: test.info().outputPath("draw.png") });

  const result = async (match: RegExp, enter: (dialog: ReturnType<typeof page.getByRole>) => Promise<void>) => {
    await page.getByRole("button", { name: match }).click();
    const dialog = page.getByRole("alertdialog");
    await enter(dialog);
    await dialog.getByRole("button", { name: "Save Result" }).click();
    await expect(dialog).toBeHidden();
  };
  const legs = async (dialog: ReturnType<typeof page.getByRole>, who: string, count: number) => {
    for (let i = 0; i < count; i++) await dialog.getByRole("button", { name: `One leg more for ${who}` }).click();
  };

  await result(/^Quarter-finals: Bob against Cat\. Enter result$/, (dialog) => legs(dialog, "Cat", 3));
  // A misspelt name, corrected from its match.
  await page.getByRole("button", { name: /^Semi-finals: Ann against Cat\. Enter result$/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Rename Cat" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Catherine");
  await page.getByRole("button", { name: "Save Name" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await result(/^Semi-finals: Ann against Catherine\. Enter result$/, (dialog) => legs(dialog, "Catherine", 3));
  await result(/^Semi-finals: Dan against Evie\. Enter result$/, (dialog) =>
    dialog.getByRole("button", { name: "Walkover" }).last().click(),
  );
  await result(/^Final: Catherine against Evie\. Enter result$/, async (dialog) => {
    // Best of 5: first to 3.
    await legs(dialog, "Catherine", 2);
    await legs(dialog, "Evie", 3);
  });

  await expect(page.getByText("Evie wins!")).toBeVisible();
  await expect(page.getByText("Complete")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("champion.png"), fullPage: true });

  // Away to another tab, and back to the tournament: its Back is still the list, not the other tab.
  const sections = page.getByRole("navigation", { name: "Sections" });
  await sections.getByRole("link", { name: "Practice" }).click();
  await expect(page.getByRole("button", { name: "Start Round The Board" })).toBeVisible();
  await sections.getByRole("link", { name: "Tournaments" }).click();
  await expect(page.getByText("Evie wins!")).toBeVisible();

  // Back to the list, where it's grouped with the venue's other tournament.
  await page.getByRole("button", { name: "Back to Tournaments" }).last().click();
  await page.getByRole("tab", { name: "Results" }).click();
  const venue = page.getByRole("region", { name: "The Rose & Crown" });
  await expect(venue.getByRole("listitem")).toHaveCount(2);
  await expect(venue.getByRole("listitem").first()).toContainText("Friday Cup");
  await expect(venue.getByRole("listitem").first()).toContainText("Evie");
  await page.screenshot({ path: test.info().outputPath("results.png") });

  // Venues are found as they're typed; tournament names aren't searched.
  await page.getByRole("searchbox", { name: "Search venues" }).fill("rose");
  await page.getByRole("region", { name: "Venues found" }).getByRole("button", { name: /^The Rose & Crown/ }).click();
  await expect(page.getByRole("heading", { name: "The Rose & Crown" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(2);
});

test("runs a tournament scored on boards: its boards, its queue, and the stats of a match a board scored", async ({ page, api }) => {
  await openHome(page);
  await openTab(page, "Tournaments");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await enterCode(page, TOURNAMENT_CODE);
  await page.getByRole("combobox", { name: "Venue" }).fill("The Bell");
  await page.getByLabel("Date").fill(dateLimits(new Date()).min);
  await page.getByLabel("Time").fill("00:00");
  await page.getByRole("tab", { name: "Draw and scoring" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  const player = page.getByRole("textbox", { name: "Player name" });
  for (const typed of ["Ann", "Bob", "Cat", "Dan"]) {
    await player.pressSequentially(typed);
    await player.press("Enter");
  }
  await page.getByRole("button", { name: "Create Tournament" }).click();
  await expect(page.getByText("501, scored on 4 boards")).toBeVisible();

  // Two boards before the draw, and the matches go straight on them.
  for (const count of [3, 2]) {
    await page.getByRole("button", { name: "One board fewer" }).click();
    await expect(page.getByRole("list", { name: "Boards" }).getByRole("listitem")).toHaveCount(count);
  }
  await page.getByRole("button", { name: "Make the Draw" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Make the Draw" }).click();
  await expect(page.getByText("Waiting · Board 1")).toBeVisible();

  // A device scans the code for Board 1.
  await page.getByRole("button", { name: "Pair Board 1" }).click();
  await expect(page.getByRole("img", { name: "QR code to pair Board 1" })).toBeInViewport();
  const tournament = api.tournaments[0]!;
  const now = new Date().toISOString();
  tournament.paired = { 1: { pairedAt: now, lastSeenAt: now } };
  await expect(page.getByRole("heading", { name: "Board 1 is Paired" })).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Done" }).click();

  // A player isn't ready: their match waits while the other is played.
  await page.getByRole("button", { name: /^Semi-finals: Cat against Dan\. Waiting on Board 2/ }).click();
  await page.getByRole("button", { name: "Put on Hold" }).click();
  await expect(page.getByText("On hold", { exact: true })).toBeVisible();

  // The board scores its match, which the organiser sees on coming back to the page.
  tournament.results[0] = { top: 3, bottom: 1 };
  tournament.stats = { 0: historyMatch("m", now) };
  fillBoards(tournament);
  tournament.version++;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByRole("button", { name: /^Semi-finals: Ann 3, Bob 1\. View match/ }).click();
  await page.getByRole("button", { name: "View Stats" }).click();
  await page.getByRole("button", { name: "Back to Tournament", exact: true }).last().click();
  await expect(page.getByRole("button", { name: /^Final: Ann against to be decided/ })).toHaveCount(0);
  await expect(page.getByRole("group", { name: /^Final: Ann against to be decided/ })).toBeVisible();
});

test("opens a finished match's stats straight from someone else's bracket", async ({ page, api }) => {
  const cup = fakeTournament({ tournamentId: ID, scoring: { startingScore: 501, boardCount: 1 }, results: [{ top: 2, bottom: 1 }, null, null], stats: { 0: historyMatch("m", new Date().toISOString()) } });
  api.tournaments = [cup];
  await page.goto(`${APP_URL}tournament?id=${ID}`);
  await expect(page.getByText("Select a finished match to see its stats.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Semi-finals: Cat against Dan/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Semi-finals: Ann 2, Bob 1. View stats" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /vs Bob$/ })).toBeVisible();
  await page.getByRole("button", { name: "Back to Tournament", exact: true }).last().click();
  await expect(page.getByRole("group", { name: "The draw" })).toBeVisible();

  // And with the browser's own Back, which a phone's gesture is.
  await page.getByRole("button", { name: "Semi-finals: Ann 2, Bob 1. View stats" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /vs Bob$/ })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("group", { name: "The draw" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`\\?id=${ID}$`));
});

test("opens a match's stats with nothing else shown in between", async ({ page, api }) => {
  api.tournaments = [fakeTournament({ tournamentId: ID, scoring: { startingScore: 501, boardCount: 1 }, results: [{ top: 2, bottom: 1 }, null, null], stats: { 0: historyMatch("m", new Date().toISOString()) } })];
  await page.goto(`${APP_URL}tournament?id=${ID}`);
  const match = page.getByRole("button", { name: "Semi-finals: Ann 2, Bob 1. View stats" });
  await expect(match).toBeVisible();
  // What's showing each time the browser draws, until it's the stats.
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    const look = () => {
      const shown = [...document.querySelectorAll("h1")].filter((heading) => heading.checkVisibility()).map((heading) => heading.textContent).join(" + ");
      if (seen.at(-1) !== shown) seen.push(shown);
      if (!shown.endsWith("vs Bob")) requestAnimationFrame(look);
    };
    look();
  });
  // Held for several draws, so a loading card would be seen, but not for so long that there should be one.
  const release = api.hold("GET", /stats$/);
  await match.click();
  await page.waitForTimeout(100);
  release();
  await expect(page.getByRole("heading", { level: 1, name: /vs Bob$/ })).toBeVisible();
  // The stats can be there before the next draw is noted. Anything seen in between stays in the list, and fails this.
  await expect.poll(() => page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(["Friday Knockout", "Won 2–1 vs Bob"]);
});

test("watches someone else's match from the bracket as its board scores it, visit by visit", async ({ page, api }) => {
  const cup = fakeTournament({ tournamentId: ID, scoring: { startingScore: 301, boardCount: 1, liveViewing: true } });
  api.tournaments = [cup];
  startOnBoard(cup, 1, 0, "top");
  await page.goto(`${APP_URL}tournament?id=${ID}`);

  await page.getByRole("button", { name: /^Semi-finals: Ann 0, Bob 0\. Live on Board 1\. Watch live$/ }).click();
  await expect(page.getByText("Board 1 · Semi-finals")).toBeVisible();
  const scores = page.getByRole("region", { name: "Scores" });
  await expect(scores.getByText("301")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Enter score" })).toHaveCount(0);

  // The board sends each visit; the screen shows it within a couple of seconds.
  const attempt = Number(cup.played![0]!.matchId.split(":")[2]);
  const visit = (score: number) => ({ score, dartsAtDouble: 0 });
  saveVisits(cup, 1, 0, { attempt, legs: { top: 0, bottom: 0 }, seq: 1, starter: "top", visits: { top: [visit(140)], bottom: [visit(26)] } });
  await expect(scores.getByText("161")).toBeVisible();
  await expect(scores.getByText("275")).toBeVisible();

  await page.getByRole("button", { name: "Bracket" }).click();
  await expect(page).toHaveURL(`${APP_URL}tournament?id=${ID}`);
});

test("shows someone else's tournament read-only, scrolling sideways through its rounds", async ({ page, api }) => {
  const players = Array.from({ length: 16 }, (_, i) => `Player ${i + 1}`);
  api.tournaments = [fakeTournament({ tournamentId: ID, players, results: [{ top: 2, bottom: 1 }, ...Array(14).fill(null)] })];

  await page.goto(`/tournament?id=${ID}`);

  await expect(page.getByRole("heading", { name: "Friday Knockout" })).toBeVisible();
  await expect(page.getByText("Run by Bob")).toBeVisible();
  await expect(page.getByRole("button", { name: /Enter result|Change result/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
  // The final is off to the side on a phone: it scrolls into view.
  const final = page.getByRole("region", { name: "Final", exact: true });
  await final.scrollIntoViewIfNeeded();
  await expect(final.getByRole("heading", { name: "Final" })).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath("read-only.png") });
});

test("shows someone else's tournament before its draw, with nothing to change", async ({ page, api }) => {
  const players = Array.from({ length: 24 }, (_, i) => `Player ${i + 1}`);
  api.tournaments = [undrawnTournament({ tournamentId: ID, players })];

  await page.goto(`/tournament?id=${ID}`);

  await expect(page.getByText("The draw hasn't been made yet.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Players (24)" }).getByRole("listitem")).toHaveCount(24);
  for (const name of ["Make the Draw", "Edit", "Delete"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
});

test("an administrator is invited, and accepts from the link", async ({ page, api }) => {
  const cup = undrawnTournament({ tournamentId: ID, creatorSubject: "sub-alice", creatorName: "Alice" });
  api.tournaments = [cup];
  await page.goto(`/tournament?id=${ID}`);
  await page.getByRole("button", { name: "Administrators" }).click();
  await page.getByRole("button", { name: "Invite an administrator" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(`${APP_URL.replace(/\/$/, "")}/tournaments/join#${ID}.`);
  await page.screenshot({ path: test.info().outputPath("invitation.png") });
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Expires in 7 days")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("administrators.png") });

  // The same link, for someone who doesn't run it yet.
  cup.creatorSubject = "sub-bob";
  await page.goto(`/tournaments/join#${tournamentInvitationCode(ID)}`);
  await expect(page.getByRole("heading", { name: "Help run Friday Knockout" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("join.png") });
  await page.getByRole("button", { name: "Become an administrator" }).click();
  await expect(page.getByRole("button", { name: "Make the Draw" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("helping.png") });
});

test.describe("signed out", () => {
  test.use({ signedIn: false });

  test("a shared link asks to log in, and comes back to the tournament", async ({ page, context, api }) => {
    api.tournaments = [fakeTournament({ tournamentId: ID })];
    const session = tokens();
    await answer(context, `https://${COGNITO.domain}`, (route) => {
      const url = new URL(route.request().url());
      // Cognito's sign-in page sends the user straight back to the app's one redirect URL, as in csp.spec.ts.
      if (url.pathname === "/oauth2/authorize") {
        const back = `${APP_URL}?code=e2e-code&state=${encodeURIComponent(url.searchParams.get("state")!)}`;
        return route.fulfill({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(back)})</script>` });
      }
      return route.fulfill({
        headers: CORS,
        json: {
          access_token: session.accessToken,
          id_token: session.idToken,
          refresh_token: session.refreshToken,
          token_type: "Bearer",
          expires_in: 3600,
        },
      });
    });

    await page.goto(`/tournament?id=${ID}`);
    await expect(page.getByText("Log in to register, see the draw and follow the results.")).toBeVisible();
    // All it asks is whether anyone can view it.
    expect(new Set(api.requests.map(({ method, path }) => `${method} ${path}`))).toEqual(new Set([`GET /public/tournaments/${ID}`]));
    await page.getByRole("button", { name: "Login" }).click();

    await expect(page).toHaveURL(`${APP_URL.replace(/\/$/, "")}/tournament?id=${ID}`);
    await expect(page.getByRole("heading", { name: "Friday Knockout" })).toBeVisible();
  });

  test("a public tournament with groups can be followed, but not watched live", async ({ page, api }) => {
    api.tournaments = [groupsTournament({ tournamentId: ID, schedule: { 3: { state: "live", board: 1, legs: { top: 1, bottom: 0 } } } })];
    await page.goto(`/tournament?id=${ID}`);
    await expect(page.getByRole("heading", { level: 1, name: "Friday Groups" })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

    await page.getByRole("button", { name: "Group 1" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Group 1" })).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: /^Group 1: Bob 1, Cat 0/ }).click();
    await expect(page.getByRole("alertdialog").getByRole("button", { name: "Log in to Watch Live" })).toBeVisible();
    expect(api.requests.every(({ path }) => path.startsWith("/public/tournaments/"))).toBe(true);
  });
});

test("follows a tournament with groups: its tables, a group's page, what's on now, and its knockout", async ({ page, api }) => {
  const cup = groupsTournament({ tournamentId: ID, creatorSubject: "sub-alice", results: [...Array(3).fill(null), { top: 2, bottom: 1 }, ...Array(11).fill(null)] });
  api.tournaments = [cup];
  await page.goto(`/tournament?id=${ID}`);

  await expect(page.getByRole("tab", { name: "Groups" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Group 1" }).click();
  await expect(page).toHaveURL(`${APP_URL}tournament?id=${ID}&group=1`);
  await expect(page.getByRole("region", { name: "Fixtures" }).getByRole("listitem")).toHaveCount(5);
  await expect(page.getByRole("region", { name: "Results" }).getByRole("button", { name: "Group 1: Bob 2, Cat 1. View match" })).toBeVisible();

  // A refresh keeps the group, and Back returns to the tabs.
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Group 1" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(`${APP_URL}tournament?id=${ID}`);

  await page.getByRole("tab", { name: "On now" }).click();
  await expect(page).toHaveURL(`${APP_URL}tournament?id=${ID}&tab=now`);
  await expect(page.getByRole("listitem", { name: "Board 1" }).getByRole("button", { name: "Group 1: Ann against Dan. Waiting on Board 1. View match" })).toBeVisible();

  // One put on hold is still there to find.
  await page.getByRole("listitem", { name: "Board 1" }).getByRole("button", { name: /^Group 1: Ann against Dan/ }).click();
  await page.getByRole("button", { name: "Put on Hold" }).click();
  await page.getByRole("region", { name: "On hold" }).getByRole("button", { name: "Group 1: Ann against Dan. On hold. View match" }).click();
  await page.getByRole("button", { name: "Put Back in the Queue" }).click();
  await expect(page.getByRole("region", { name: "On hold" })).toBeHidden();

  await page.getByRole("tab", { name: "Knockout" }).click();
  await expect(page.getByText("The knockout draw will be shown once every group match has been played.")).toBeVisible();
  cup.results = groupResults();
  fillBoards(cup);
  cup.version++;
  await page.reload();
  await expect(page.getByRole("button", { name: /^Semi-finals: Ann against Fay/ })).toBeVisible();
});

test("confirms the registered players who have turned up, and a reserve for one who hasn't, and draws them", async ({ page, api }) => {
  const registrations = [
    ...["Ann", "Bob", "Cat", "Dan", "Eve"].map((name) => registrant(name)),
    ...["Fay", "Gus"].map((name) => registrant(name, "reserve")),
  ];
  const cup = undrawnTournament({ creatorSubject: "sub-alice", players: [], registrations, isRegistrationOpen: true, maxPlayers: 5 });
  api.tournaments = [cup];
  await page.goto(`/tournament?id=${cup.tournamentId}`);
  await expect(page.getByText("The draw needs at least 4 confirmed players. You have 0.")).toBeVisible();
  await page.getByRole("button", { name: "Players", exact: true }).click();

  await page.getByRole("checkbox", { name: "Select all" }).check();
  await page.getByRole("checkbox", { name: "Dan" }).uncheck();
  await page.screenshot({ path: test.info().outputPath("registered.png"), fullPage: true });
  await page.getByRole("button", { name: "Confirm 4 Registrations" }).click();
  await expect(page.getByRole("heading", { name: "Confirmed (4)" })).toBeVisible();
  await page.getByRole("button", { name: "Confirm Gus" }).click();
  await expect(page.getByRole("heading", { name: "Confirmed (5)" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("confirmed.png"), fullPage: true });
  await page.getByRole("button", { name: "Back to the Tournament" }).last().click();

  await page.getByRole("button", { name: "Make the Draw" }).click();
  await expect(page.getByRole("alertdialog").getByText(/^5 players will be drawn.* 1 registered player hasn't been confirmed, and won't be in it\.$/)).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Make the Draw" }).click();
  const quarters = page.getByRole("region", { name: "Quarter-finals" });
  await expect(quarters.getByText("Gus")).toBeVisible();
  await expect(page.getByText("Dan")).toHaveCount(0);
});

test("creates a tournament with groups, pairs its boards and makes the draw", async ({ page, api }) => {
  await page.goto("/tournaments/new");
  await enterCode(page, TOURNAMENT_CODE);
  await page.getByRole("radio", { name: "Groups, then knockout" }).check();
  await page.getByRole("combobox", { name: "Venue" }).fill("The Crown");
  await page.getByRole("combobox", { name: "Venue" }).press("Escape");
  await page.getByLabel("Date").fill(dateLimits(new Date()).max);
  await page.getByLabel("Time").fill("19:30");
  await page.getByRole("button", { name: "Next" }).click();
  const name = page.getByRole("textbox", { name: "Player name" });
  for (const typed of ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"]) {
    await name.fill(typed);
    await name.press("Enter");
  }
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText(/^8 players: 2 groups of 4\./)).toBeVisible();
  await page.getByRole("button", { name: "Create Tournament" }).click();

  const draw = page.getByRole("button", { name: "Make the Draw" });
  await expect(page.getByText("Not paired yet: Board 1, Board 2.")).toBeVisible();
  await expect(draw).toBeDisabled();
  const now = new Date().toISOString();
  api.tournaments.at(-1)!.paired = { 1: { pairedAt: now, lastSeenAt: now }, 2: { pairedAt: now, lastSeenAt: now } };
  await page.reload();
  await draw.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Make the Draw" }).click();
  await expect(page.getByRole("table", { name: "Group 2" })).toBeVisible();
});

test("runs a tournament with groups: chooses a marker, removes a player, and records nearest the bull", async ({ page, api }) => {
  // Ann, Bob and Cat beat each other in a circle once the last match, Ann against Cat, is entered.
  const cup = groupsTournament({ tournamentId: ID, creatorSubject: "sub-alice", results: groupResults().with(7, null) });
  api.tournaments = [cup];
  await page.goto(`/tournament?id=${ID}&group=1`);
  const sheet = page.getByRole("alertdialog");

  await page.getByRole("button", { name: /^Group 1: Ann against Cat/ }).click();
  await sheet.getByRole("button", { name: "Change Marker" }).click();
  await sheet.getByRole("button", { name: "Hal" }).click();
  await expect(sheet.getByText("Marker: Hal")).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Remove a Player" }).click();
  await sheet.getByRole("button", { name: "Dan" }).click();
  await sheet.getByRole("button", { name: "Remove Player" }).click();
  await expect(page.getByText("Dan was removed. None of their matches count.")).toBeVisible();

  await page.getByRole("button", { name: /^Group 1: Ann against Cat/ }).click();
  await sheet.getByRole("button", { name: "Enter Result" }).click();
  await sheet.getByRole("button", { name: "One leg more for Cat" }).click({ clickCount: 2 });
  await sheet.getByRole("button", { name: "Save Result" }).click();

  await page.getByRole("button", { name: "Record Nearest the Bull" }).click();
  await sheet.getByRole("button", { name: "Bob" }).click();
  await sheet.getByRole("button", { name: "Ann" }).click();
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Decided by nearest the bull: Bob, Ann and Cat.")).toBeVisible();

  await page.getByRole("button", { name: "Back to Groups" }).first().click();
  await page.getByRole("tab", { name: "Knockout" }).click();
  await expect(page.getByRole("button", { name: /^Semi-finals: Bob against Fay/ })).toBeVisible();
});
