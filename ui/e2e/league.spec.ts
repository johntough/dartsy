import type { Page } from "@playwright/test";
import { startLimits } from "../src/lib/league-setup";
import { formatDate } from "../src/lib/fixtures";
import { draftSeason, fakeLeague, fakeResult, INVITATION_CODE } from "../src/test/fake-leagues";
import { LEAGUE_CODE } from "../src/test/fake-match-engine";
import { answer, CORS, enterCode, expect, openHome, openTab, test, tokens } from "./fixtures";
import { APP_URL, COGNITO } from "./settings";
import { fakeTournament } from "../src/test/fake-tournaments";

/*
 * Leagues, on each device: setting one up as its creator does, following and running it, and what a visitor sees without
 * signing in. What each screen shows is tested in src/components/league-*.test.tsx; the rules in league-service.
 */

const HOME = "/leagues/eastwick";

/** A live season, with one of Division 1's three matches played. */
function liveSeason() {
  const season = draftSeason([["2026-10-05", "Anchor", "Bell"], ["2026-10-12", "Bell", "Crown"], ["2026-10-19", "Dolphin", "Anchor"]], { status: "live" });
  season.divisions[0]!.results = {
    fixture1: fakeResult(7, 4, { oneEighties: [{ teamId: "t1", player: "Dave S", count: 2 }], checkouts: [{ teamId: "t2", player: "Bo", score: 121 }] }),
  };
  return season;
}

/** Whether everything fits across the page. */
const fits = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll("header, nav, nav a, main, main div")].every((element) => element.scrollWidth <= element.clientWidth + 1 || getComputedStyle(element).overflowX === "hidden"));

/** `days` after a date. */
const after = (date: string, days: number) => new Date(Date.parse(date) + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

test("creates a two-division league and a season, adds fixtures on two dates, moves one, and goes live", async ({ page, api }) => {
  await openHome(page);
  await openTab(page, "Leagues");
  await page.getByRole("button", { name: "Create" }).click();
  await enterCode(page, LEAGUE_CODE);
  await page.getByRole("textbox", { name: "League name" }).fill("Eastwick & District Darts");
  await expect(page.getByRole("textbox", { name: "Web address" })).toHaveValue("eastwick-and-district-darts");
  await page.getByRole("textbox", { name: "Web address" }).fill("Eastwick");
  await expect(page.getByText("That address is free")).toBeAttached();
  await page.getByRole("textbox", { name: /^Description/ }).fill("Monday night darts across Eastwick and district.");
  await page.getByRole("tab", { name: "2" }).click();
  await page.screenshot({ path: test.info().outputPath("details.png") });
  await page.getByRole("button", { name: "Next" }).click();

  // On the device's keyboard: Enter adds each team and keeps the keyboard up.
  const team = page.getByRole("textbox", { name: "Team name" });
  const add = async (...names: string[]) => {
    for (const name of names) {
      await team.pressSequentially(name);
      await team.press("Enter");
    }
  };
  await add("Crown A", "Railway Arms", "Black Horse", "Fox & Hounds");
  await expect(team).toBeFocused();
  await page.getByRole("tab", { name: "Division 2" }).click();
  await add("The Anchor", "White Swan", "Star Inn");
  await page.screenshot({ path: test.info().outputPath("teams.png") });
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("First to 7. A 6–6 draw is possible.")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("format.png") });
  await page.getByRole("button", { name: "Create League" }).click();

  // Its own page, to begin its first season from.
  await expect(page).toHaveURL(/\/leagues\/eastwick$/);
  await page.getByRole("button", { name: "Create a season" }).click();
  await page.getByRole("textbox", { name: "Season name" }).fill("Winter 2026/27");
  await page.getByRole("button", { name: "Next" }).click();
  await page.screenshot({ path: test.info().outputPath("season-teams.png") });
  await page.getByRole("button", { name: "Next" }).click();
  const start = startLimits(new Date()).min;
  await page.getByLabel("Start date").fill(start);
  await page.getByRole("button", { name: "Create Season" }).click();

  await expect(page).toHaveURL(/\/leagues\/season\/fixtures\?id=[0-9a-f-]{36}&season=[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Winter 2026/27 Fixtures" })).toBeVisible();
  const addFixture = async (home: string, away: string) => {
    await page.getByRole("combobox", { name: "Home team" }).selectOption(home);
    await page.getByRole("combobox", { name: "Away team" }).selectOption(away);
    await page.getByRole("button", { name: "Add fixture" }).click();
  };
  await addFixture("Crown A", "Railway Arms");
  await addFixture("Black Horse", "Fox & Hounds");
  await page.getByLabel("Date").fill(after(start, 7));
  await addFixture("Fox & Hounds", "Crown A");
  await expect(page.getByRole("region", { name: formatDate(start) }).getByRole("listitem")).toHaveCount(2);

  // A refresh, or a phone that dropped the page, loses nothing.
  await page.reload();
  await expect(page.getByRole("region", { name: formatDate(after(start, 7)) }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByText("Unsaved changes to Division 1.")).toBeVisible();

  await page.getByRole("button", { name: `Move day: ${formatDate(after(start, 7))}` }).click();
  await page.getByLabel("New date").fill(after(start, 14));
  await page.getByRole("button", { name: "Move 1 Fixture" }).click();
  await expect(page.getByRole("region", { name: formatDate(after(start, 14)) })).toContainText("Fox & Hounds v Crown A");
  // Railway Arms and Black Horse have no match that day: one as an opponent, then the last from the shortcut.
  await page.getByLabel("Date").fill(after(start, 14));
  await page.getByRole("combobox", { name: "Home team" }).selectOption("Black Horse");
  await page.getByRole("combobox", { name: "Away team" }).selectOption("Free week");
  await page.screenshot({ path: test.info().outputPath("team-free-week.png") });
  await page.getByRole("button", { name: "Add free week" }).click();
  await page.getByRole("button", { name: "Add Railway Arms's free week" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("left-over.png") });
  await page.getByRole("button", { name: "Add Railway Arms's free week" }).click();
  await expect(page.getByRole("region", { name: formatDate(after(start, 14)) })).toContainText("Railway Arms · Free week");
  // A break for every division.
  await page.getByRole("tab", { name: "League break" }).click();
  await page.getByLabel("Date").fill(after(start, 21));
  await page.getByRole("textbox", { name: "Title" }).fill("Christmas break");
  await page.getByRole("textbox", { name: /^Description/ }).fill("Back in January.");
  await page.screenshot({ path: test.info().outputPath("free-week.png") });
  await page.getByRole("button", { name: "Add break" }).click();
  await expect(page.getByRole("region", { name: formatDate(after(start, 14)) })).toContainText("Black Horse · Free week");
  await expect(page.getByRole("region", { name: formatDate(after(start, 21)) })).toContainText("Christmas break");
  await page.screenshot({ path: test.info().outputPath("editor.png") });
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("To go live, add fixtures to Division 2.")).toBeVisible();

  await page.getByRole("tab", { name: "Division 2" }).click();
  await expect(page.getByText("Christmas break")).toBeVisible();
  await addFixture("The Anchor", "Star Inn");
  await page.getByRole("button", { name: "Go live" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Go Live" }).click();
  // Its table, ready to share.
  await expect(page.getByRole("rowheader", { name: "Crown A" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Share" })).toBeVisible();
  expect(api.leagues[0]).toMatchObject({ address: "eastwick", seasons: [{ status: "live" }] });
  expect(api.leagues[0]!.seasons[0]!.divisions.map(({ fixtures }) => fixtures.length)).toEqual([3, 1]);
  expect(api.leagues[0]!.seasons[0]!.divisions.map(({ freeWeeks }) => freeWeeks!.length)).toEqual([3, 1]);

  // Both dates have gone, so they're among the results.
  await page.getByRole("tab", { name: "Results" }).click();
  await expect(page.getByText("Christmas break")).toBeVisible();
  await expect(page.getByText("Black Horse · Free week")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("free-weeks.png") });
});

test("fits a small phone, with the longest names and five divisions", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/leagues/new");
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("code.png") });
  await enterCode(page, LEAGUE_CODE);
  await page.getByRole("textbox", { name: "League name" }).fill("The Eastwick and District Monday Darts L");
  await page.getByRole("tab", { name: "5" }).click();
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("details.png") });
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("textbox", { name: "Team name" }).fill("Eastwick Working Mens Club B W");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("button", { name: /^Remove/ })).toBeInViewport();
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("teams.png") });
});

test("an administrator enters a result with a 180, which reaches the table and stats", async ({ page, api }) => {
  api.leagues = [fakeLeague({ seasons: [liveSeason()] })];
  await openHome(page);
  await openTab(page, "Leagues");
  await page.screenshot({ path: test.info().outputPath("list.png") });
  await page.getByRole("button", { name: /^Eastwick Darts/ }).click();
  await expect(page.getByRole("row", { name: /Anchor/ })).toContainText("3");
  await page.screenshot({ path: test.info().outputPath("table.png") });

  await page.getByRole("tab", { name: "Fixtures" }).click();
  await page.screenshot({ path: test.info().outputPath("fixtures.png") });
  await page.getByRole("button", { name: "Enter result: Bell v Crown" }).click();
  // Typed over the 0 that's there, on the device's keyboard.
  await page.getByRole("textbox", { name: "Bell's games" }).click();
  await page.keyboard.type("7");
  await page.getByRole("button", { name: "One game more for Crown" }).click();
  await page.getByRole("button", { name: "Add 180s" }).click();
  await page.getByRole("button", { name: "Bo", exact: true }).click();
  await page.screenshot({ path: test.info().outputPath("result.png") });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Save Result" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("tab", { name: "Results" }).click();
  await expect(page.getByRole("button", { name: "7 – 1, change result: Bell v Crown" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("results.png") });
  await page.getByRole("tab", { name: "Stats" }).click();
  await expect(page.getByRole("region", { name: "Most 180s" }).getByRole("listitem")).toHaveCount(2);
  await page.screenshot({ path: test.info().outputPath("stats.png") });
  await page.getByRole("tab", { name: "Table" }).click();
  await page.getByRole("button", { name: "View detail" }).click();
  await expect(page.getByRole("row", { name: /Crown/ })).toContainText("−6");
  expect(await fits(page)).toBe(true);

  // A tab isn't a step in the history: Back leaves the league, for the list.
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Leagues" })).toBeVisible();
});

test("another player can follow it, but change nothing", async ({ page, api }) => {
  api.leagues = [fakeLeague({ creatorSubject: "sub-bob", seasons: [liveSeason()] })];
  await page.goto(`${HOME}?tab=fixtures`);
  await expect(page.getByRole("region", { name: /12 Oct/ })).toContainText("Bell");
  await expect(page.getByRole("button", { name: /Manage|result/ })).toHaveCount(0);
});

test("a season is finished, and an administrator invited", async ({ page, api }) => {
  api.leagues = [fakeLeague({ seasons: [liveSeason()] })];
  await page.goto(HOME);
  await page.getByRole("button", { name: "Manage" }).click();
  await expect(page.getByRole("button", { name: "Delete league" })).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath("manage.png") });
  await page.getByRole("button", { name: "Finish season" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Finish Season" }).click();
  await expect(page.getByRole("combobox", { name: "Season" })).toContainText("Winter · Finished");

  await page.getByRole("button", { name: "Manage" }).click();
  await page.getByRole("button", { name: "Administrators" }).click();
  await page.getByRole("button", { name: "Invite an administrator" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(`${APP_URL.replace(/\/$/, "")}/leagues/join#`);
  await page.screenshot({ path: test.info().outputPath("invitation.png") });
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Expires in 7 days")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("administrators.png") });
});

test("a team that has folded is removed, voiding its results", async ({ page, api }) => {
  api.leagues = [fakeLeague({ seasons: [liveSeason()] })];
  await page.goto(HOME);
  await page.getByRole("button", { name: "Manage" }).click();
  await page.getByRole("button", { name: "Remove a team" }).click();
  await page.getByRole("combobox", { name: "Team" }).selectOption("Bell");
  await page.screenshot({ path: test.info().outputPath("remove-team.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Remove Team" }).click();
  await expect(page.getByText("Bell left during the season. Its results are void.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Bell/ })).toHaveCount(0);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("removed-table.png"), animations: "disabled" });
  await page.getByRole("tab", { name: "Results" }).click();
  await expect(page.getByText("Void", { exact: true }).first()).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("void-results.png"), animations: "disabled" });
});

test("each division has its own format", async ({ page, api }) => {
  await page.goto("/leagues/new");
  await enterCode(page, LEAGUE_CODE);
  await page.getByRole("textbox", { name: "League name" }).fill("Eastwick");
  await page.getByRole("tab", { name: "2" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  for (const [division, names] of [[1, ["Anchor", "Bell"]], [2, ["Crown", "Dolphin"]]] as const) {
    await page.getByRole("tab", { name: `Division ${division}` }).click();
    for (const name of names) {
      await page.getByRole("textbox", { name: "Team name" }).fill(name);
      await page.getByRole("button", { name: "Add" }).click();
    }
  }
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("switch", { name: "Same format for all divisions" })).toBeChecked();
  await page.screenshot({ path: test.info().outputPath("same-format.png"), animations: "disabled" });
  await page.getByRole("switch", { name: "Same format for all divisions" }).click();
  await page.getByRole("tab", { name: "Division 2" }).click();
  await page.getByRole("slider", { name: "Best of" }).press("ArrowLeft");
  await expect(page.getByText("First to 6. No draws.")).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("own-format.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Create League" }).click();
  await page.getByRole("button", { name: "Create a season" }).waitFor();
  expect(api.leagues[0]!.setup.rules.map(({ bestOf }) => bestOf)).toEqual([12, 11]);
});

test("the divisions are given names", async ({ page, api }) => {
  const season = liveSeason();
  // As many as there can be, with the longest names: they still fit a phone.
  season.divisions.push(...[3, 4, 5].map(() => structuredClone(season.divisions[1]!)));
  api.leagues = [fakeLeague({ seasons: [season] })];
  await page.goto(HOME);
  await page.getByRole("button", { name: "Manage" }).click();
  await page.getByRole("button", { name: "Division names" }).click();
  const name = (division: number) => page.getByRole("textbox", { name: `Division ${division}` });
  for (const [index, text] of ["Premier Division One", "Gold", "Silver", "Bronze"].entries()) await name(index + 1).fill(text);
  await page.screenshot({ path: test.info().outputPath("name-divisions.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("tab", { name: "Gold" }).click();
  await expect(page.getByRole("tab", { name: "Gold" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Division 5" })).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("named-divisions.png"), animations: "disabled" });
});

test("a match is moved to a neutral venue", async ({ page, api }) => {
  api.tournaments = [fakeTournament({ venueName: "The Plough" })];
  api.leagues = [fakeLeague({ seasons: [liveSeason()] })];
  await page.goto(`${HOME}?tab=fixtures`);
  await page.getByRole("button", { name: "Change date or venue: Bell v Crown" }).click();
  await page.getByRole("tab", { name: "Venue", exact: true }).click();
  await page.getByRole("tab", { name: "Neutral venue" }).click();
  await expect(page.getByRole("combobox", { name: "Neutral venue" })).toBeEnabled();
  await page.getByRole("combobox", { name: "Neutral venue" }).selectOption("The Plough");
  await page.screenshot({ path: test.info().outputPath("choose-venue.png"), animations: "disabled" });
  await page.getByRole("combobox", { name: "Neutral venue" }).selectOption("Add new venue…");
  await page.getByRole("textbox", { name: "New venue's name" }).fill("Eastwick Town Hall");
  await page.screenshot({ path: test.info().outputPath("change-venue.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Change Venue" }).click();
  await expect(page.getByText("Neutral venue: Eastwick Town Hall")).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("neutral-venue.png"), animations: "disabled" });
});

test("a match is postponed, then rearranged once there's a date", async ({ page, api }) => {
  api.leagues = [fakeLeague({ seasons: [liveSeason()] })];
  await page.goto(`${HOME}?tab=fixtures`);
  await page.getByRole("button", { name: "Change date or venue: Bell v Crown" }).click();
  await page.screenshot({ path: test.info().outputPath("rearrange.png"), animations: "disabled" });
  await page.getByRole("tab", { name: "Postpone" }).click();
  await page.screenshot({ path: test.info().outputPath("postpone.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Postpone", exact: true }).click();
  await expect(page.getByText("Postponed", { exact: true })).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("postponed.png"), animations: "disabled" });

  await page.getByRole("button", { name: "Change date or venue: Bell v Crown" }).click();
  await page.getByLabel("New date").fill("2026-11-02");
  await page.getByRole("button", { name: "Rearrange", exact: true }).click();
  await expect(page.getByRole("region", { name: /^Mon 2 Nov/ })).toContainText("Bell");
  await expect(page.getByText("Postponed", { exact: true })).toHaveCount(0);
});

test("a finished season has a promotion play-off, between divisions", async ({ page, api }) => {
  const season = liveSeason();
  season.status = "complete";
  api.leagues = [fakeLeague({ seasons: [season] })];
  await page.goto(`${HOME}?tab=fixtures`);
  await page.getByRole("button", { name: "Add a play-off" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("Promotion play-off");
  await page.getByLabel("Date").fill("2026-11-02");
  await page.getByRole("combobox", { name: "Home team" }).selectOption("Bell");
  await page.getByRole("combobox", { name: "Away team" }).selectOption("Eagle");
  await expect(page.getByRole("button", { name: "Add Play-Off" })).toBeDisabled();
  await page.getByRole("tab", { name: "Neutral venue" }).click();
  await page.getByRole("textbox", { name: "New venue's name" }).fill("Eastwick Town Hall");
  await page.screenshot({ path: test.info().outputPath("add-play-off.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Add Play-Off" }).click();
  const playOffs = page.getByRole("region", { name: "Play-offs" });
  await expect(playOffs).toContainText("Division 1 v Division 2");
  await expect(playOffs).toContainText("Neutral venue: Eastwick Town Hall");
  await page.screenshot({ path: test.info().outputPath("play-off.png") });

  await page.getByRole("button", { name: "Enter result: Bell v Eagle" }).click();
  await page.getByRole("textbox", { name: "Eagle's games" }).click();
  await page.keyboard.type("7");
  await page.getByRole("button", { name: "Save Result" }).click();
  await expect(playOffs).toHaveCount(0);
  await page.getByRole("tab", { name: "Division 2" }).click();
  await page.getByRole("tab", { name: "Results" }).click();
  await expect(page.getByRole("button", { name: "0 – 7, change result: Bell v Eagle" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("play-off-result.png") });
  expect(await fits(page)).toBe(true);
});

test("an invitation is accepted from its link", async ({ page, api }) => {
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const invitations = [{ invitationId: "i1", code: INVITATION_CODE, createdAt: new Date().toISOString(), expiresAt }];
  api.leagues = [fakeLeague({ creatorSubject: "sub-bob", seasons: [liveSeason()], invitations })];
  await page.goto(`/leagues/join#${INVITATION_CODE}`);
  await expect(page.getByRole("heading", { name: "Help run Eastwick Darts" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("join.png") });
  await page.getByRole("button", { name: "Become an administrator" }).click();
  await expect(page.getByRole("button", { name: "Manage" })).toBeVisible();
});

test("the bar and a league fit a small phone, with long names and five divisions", async ({ page, api }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const season = liveSeason();
  season.divisions[0]!.teams = ["Eastwick Working Mens Club B W", "Railway-and-Harbourmasters-Arms", "Crown", "Dolphin"];
  season.divisions.push(...[3, 4, 5].map(() => ({ teams: ["Xi", "Yo"], fixtures: [], version: 1 })));
  api.leagues = [fakeLeague({ name: "The Eastwick and District Monday Darts L", seasons: [season] })];
  await page.goto(HOME);
  await expect(page.getByRole("rowheader", { name: /^Eastwick Working/ })).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("small-table.png") });
  for (const tab of ["Fixtures", "Results", "Stats"]) {
    await page.getByRole("tab", { name: tab }).click();
    expect(await fits(page), tab).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`small-${tab}.png`) });
  }
  await page.getByRole("tab", { name: "Results" }).click();
  await page.getByRole("button", { name: /change result/ }).click();
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("small-result.png") });
});

test.describe("signed out", () => {
  test.use({ signedIn: false });

  /** Cognito's sign-in page, sending the user straight back to the app's one redirect URL, as in tournament.spec.ts. */
  async function signInAtCognito(context: Parameters<typeof answer>[0]) {
    const session = tokens();
    await answer(context, `https://${COGNITO.domain}`, (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/oauth2/authorize") {
        const back = `${APP_URL}?code=e2e-code&state=${encodeURIComponent(url.searchParams.get("state")!)}`;
        return route.fulfill({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(back)})</script>` });
      }
      const { accessToken: access_token, idToken: id_token, refreshToken: refresh_token } = session;
      return route.fulfill({ headers: CORS, json: { access_token, id_token, refresh_token, token_type: "Bearer", expires_in: 3600 } });
    });
  }

  test("a league's link shows its table, fixtures, results and stats, and leads to Practice", async ({ page, context, api }) => {
    api.leagues = [fakeLeague({ seasons: [liveSeason()] })];
    await signInAtCognito(context);
    await page.goto(HOME);
    await expect(page.getByRole("rowheader", { name: "Anchor" })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await page.screenshot({ path: test.info().outputPath("public.png"), fullPage: true });
    for (const tab of ["Fixtures", "Results", "Stats"]) {
      await page.getByRole("tab", { name: tab }).click();
      await expect(page.getByRole("tabpanel").getByRole("region").first()).toBeVisible();
    }
    await expect(page.getByRole("navigation")).toHaveCount(0);
    // Nothing that needs an account, and no token to anything.
    expect(api.requests.every(({ path }) => path.startsWith("/public/"))).toBe(true);

    await page.getByRole("button", { name: "Sign in to play" }).click();
    await expect(page).toHaveURL(/\/practice$/);
    await expect(page.getByRole("link", { name: "Practice" })).toHaveAttribute("aria-current", "page");
  });

  test("an invitation is kept through sign-in, and then accepted", async ({ page, context, api }) => {
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const invitations = [{ invitationId: "i1", code: INVITATION_CODE, createdAt: new Date().toISOString(), expiresAt }];
    api.leagues = [fakeLeague({ creatorSubject: "sub-bob", seasons: [liveSeason()], invitations })];
    await signInAtCognito(context);
    await page.goto(`/leagues/join#${INVITATION_CODE}`);
    await page.getByRole("button", { name: "Log in or sign up" }).click();
    await page.getByRole("button", { name: "Become an administrator" }).click();
    await expect(page).toHaveURL(/\/leagues\/eastwick$/);
    await expect(page.getByRole("button", { name: "Manage" })).toBeVisible();
  });

  test("a private league shows once they've logged in", async ({ page, context, api }) => {
    api.leagues = [fakeLeague({ isPublic: false, creatorSubject: "sub-bob", seasons: [liveSeason()] })];
    await signInAtCognito(context);
    await page.goto(HOME);
    await page.getByRole("button", { name: "Log in to check" }).click();
    await expect(page).toHaveURL(/\/leagues\/eastwick$/);
    await expect(page.getByRole("heading", { name: "Eastwick Darts" })).toBeVisible();
  });
});
