import { cleanup, act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fixturesPath, newSeasonPath } from "@/lib/league";
import { startLimits } from "@/lib/league-setup";
import { App } from "@/test/app";
import { LEAGUE_CODE } from "@/test/fake-match-engine";
import { amplifyAuthModule, api, draftSeason, fakeLeague, LEAGUE_ID, resetFakes, router, SEASON_ID, session, toasts } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/components/amplify-provider", () => ({ default: ({ children }: { children: React.ReactNode }) => children }));

beforeEach(() => {
  resetFakes();
  api.leagues = [fakeLeague()];
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => userEvent.click(button(name));
const enterCode = async (code = LEAGUE_CODE) => userEvent.type(await screen.findByRole("textbox", { name: "Code" }), `${code}{Enter}`);
const MONDAY = "2026-10-05";
const NEXT_MONDAY = "2026-10-12";

function openAt(path: string) {
  router.reset(path);
  render(<App />);
}

describe("NewLeagueScreen", () => {
  it("leads to the new league's page, whose first season is next, and cancels to where it was opened", async () => {
    openAt("/leagues/new");
    await enterCode();
    await userEvent.type(await screen.findByRole("textbox", { name: "League name" }), "Northside");
    await click("Next");
    fireEvent.paste(await screen.findByRole("textbox", { name: "Team name" }), { clipboardData: { getData: () => "Anchor\nBell" } });
    await click("Next");
    await click("Create League");

    expect(await screen.findByRole("heading", { name: "Northside" })).toBeInTheDocument();
    expect(router.history).toEqual(["/leagues/northside"]);
    await click("Create a season");
    expect(await screen.findByRole("heading", { name: "New Season" })).toBeInTheDocument();
    expect(router.location).toBe(newSeasonPath(api.leagues[1]!.leagueId));
    await click("Cancel");
    await waitFor(() => expect(router.location).toBe("/leagues/northside"));
  });

  it("asks someone signed out to log in", async () => {
    session.token = undefined;
    openAt("/leagues/new");
    expect(await screen.findByText("Please log in to start playing.")).toBeInTheDocument();
    expect(amplifyAuthModule.signInWithRedirect).not.toHaveBeenCalled();
  });
});

describe("NewSeasonScreen", () => {
  const { min, max } = startLimits(new Date());
  const nameBox = () => screen.findByRole("textbox", { name: "Season name" });

  it("starts from the last season's teams and rules, and leads to its fixtures", async () => {
    api.leagues = [fakeLeague({ seasons: [draftSeason([], { status: "complete", name: "Summer" })], setup: { divisions: [["Anchor", "Bell"], ["Crown", "Dolphin", "Eagle"]], rules: [{ bestOf: 11, win: 2, draw: null }, { bestOf: 11, win: 2, draw: null }] } })];
    openAt(newSeasonPath(LEAGUE_ID));

    // Its first season came with the league: this one needs a code of its own.
    expect(await screen.findByText("Creating a season needs a code while Dartsy is being tested. It's free.")).toBeInTheDocument();
    expect(screen.getByText("Step 1 of 4: Code")).toBeInTheDocument();
    await enterCode();
    await userEvent.type(await nameBox(), "summer");
    expect(screen.getByText("This league already has a season called summer")).toBeInTheDocument();
    expect(button("Next")).toBeDisabled();
    await userEvent.clear(await nameBox());
    await userEvent.type(await nameBox(), "Winter");
    await click("Next");

    expect(screen.getByText(/^Filled in from the last season/)).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Best of" })).toHaveAttribute("aria-valuenow", "11");
    await userEvent.click(screen.getByRole("tab", { name: /Division\s2/ }));
    await click("Move Eagle up to Division 1");
    await click("Next");

    const date = screen.getByLabelText("Start date");
    expect(date).toHaveAttribute("min", min);
    expect(button("Create Season")).toBeDisabled();
    fireEvent.change(date, { target: { value: "2020-01-01" } });
    expect(screen.getByText("Choose a date within a year of today")).toBeInTheDocument();
    expect(button("Create Season")).toBeDisabled();
    fireEvent.change(date, { target: { value: max } });
    await click("Create Season");

    expect(await screen.findByRole("heading", { name: "Winter Fixtures" })).toBeInTheDocument();
    const created = api.leagues[0]!.seasons[1]!;
    expect(router.location).toBe(fixturesPath(LEAGUE_ID, created.seasonId));
    expect(created).toMatchObject({ name: "Winter", startDate: max });
    expect(api.leagueCodes).toEqual([]);
    expect(created.divisions.map(({ teams }) => teams)).toEqual([["Anchor", "Bell", "Eagle"], ["Crown", "Dolphin"]]);
    expect(api.leagues[0]!.setup.rules).toEqual([{ bestOf: 11, win: 2, draw: null }, { bestOf: 11, win: 2, draw: null }]);
  });

  it("starts from the last season's division names, which can be changed (D52)", async () => {
    api.leagues[0]!.setup.divisionNames = ["Gold", "Silver"];
    openAt(newSeasonPath(LEAGUE_ID));
    await userEvent.type(await nameBox(), "Winter");
    await click("Next");
    const division = screen.getByRole("textbox", { name: "Division name (optional)" });
    expect(division).toHaveValue("Gold");
    await userEvent.click(screen.getByRole("tab", { name: "Silver" }));
    expect(screen.getByRole("list", { name: "Silver's teams" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move Fox up to Gold" })).toBeInTheDocument();
    await userEvent.clear(division);
    await userEvent.type(division, "Gold");
    expect(screen.getByText("Two divisions are called Gold")).toBeInTheDocument();
    expect(button("Next")).toBeDisabled();
    await userEvent.clear(division);
    await userEvent.type(division, "Bronze");
    await click("Next");
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: min } });
    await click("Create Season");
    await screen.findByRole("heading", { name: "Winter Fixtures" });
    expect(api.leagues[0]!.seasons[0]!.divisionNames).toEqual(["Gold", "Bronze"]);
    // The editor's too.
    expect(screen.getByRole("tab", { name: "Gold" })).toBeInTheDocument();
    expect(screen.getByText("To go live, add fixtures to Gold and Bronze.")).toBeInTheDocument();
  });

  it("can have a different format in each division, kept for the next season (D53)", async () => {
    api.leagues[0]!.setup.divisionNames = ["Gold", "Silver"];
    openAt(newSeasonPath(LEAGUE_ID));
    await userEvent.type(await nameBox(), "Winter");
    await click("Next");
    const same = screen.getByRole("switch", { name: "Same format for all divisions" });
    expect(same).toBeChecked();
    expect(screen.queryByRole("tablist", { name: "Division's format" })).not.toBeInTheDocument();
    await userEvent.click(same);
    const formats = within(screen.getByRole("tablist", { name: "Division's format" }));
    await userEvent.click(formats.getByRole("tab", { name: "Silver" }));
    screen.getByRole("slider", { name: "Best of" }).focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.getByText("First to 6. No draws.")).toBeInTheDocument();
    await userEvent.click(formats.getByRole("tab", { name: "Gold" }));
    expect(screen.getByText("First to 7. A 6–6 draw is possible.")).toBeInTheDocument();
    await click("Next");
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: min } });
    await click("Create Season");
    await screen.findByRole("heading", { name: "Winter Fixtures" });
    const rules = [{ bestOf: 12, win: 3, draw: 1 }, { bestOf: 11, win: 3, draw: null }];
    expect(api.leagues[0]!.setup.rules).toEqual(rules);

    // The next season starts with them, and says they differ.
    api.leagues[0]!.seasons[0]!.status = "complete";
    api.leagues[0]!.seasonsAllowed = 1;
    cleanup();
    openAt(newSeasonPath(LEAGUE_ID));
    await userEvent.type(await nameBox(), "Spring");
    await click("Next");
    expect(screen.getByRole("switch", { name: "Same format for all divisions" })).not.toBeChecked();
    // One division has no need of the switch.
    await userEvent.click(screen.getByRole("tab", { name: "1" }));
    expect(screen.queryByRole("switch", { name: "Same format for all divisions" })).not.toBeInTheDocument();
  });

  it("can have other divisions and rules, kept when going back", async () => {
    openAt(newSeasonPath(LEAGUE_ID));
    await userEvent.type(await nameBox(), "Winter");
    await click("Next");
    await userEvent.click(screen.getByRole("tab", { name: "1" }));
    await click("One point more for a win");
    await click("Back");
    expect(await nameBox()).toHaveValue("Winter");
    await click("Next");
    await click("Next");
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: min } });
    await click("Create Season");
    await screen.findByRole("heading", { name: "Winter Fixtures" });
    expect(api.leagues[0]!.setup).toEqual({ divisions: [["Anchor", "Bell", "Crown", "Dolphin"]], rules: [{ bestOf: 12, win: 4, draw: 1 }] });
  });

  it("keeps what's been entered even if the league can't be loaded again", async () => {
    openAt(newSeasonPath(LEAGUE_ID));
    await toCreate();
    api.fail("POST", /seasons$/, 409);
    api.fail("GET", /^\/leagues\//, 500);
    await click("Create Season");
    expect(await nameBox()).toHaveValue("Winter");
  });

  async function toCreate() {
    await userEvent.type(await nameBox(), "Winter");
    await click("Next");
    expect(screen.getByText(/^As you set up the league/)).toBeInTheDocument();
    await click("Next");
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: min } });
  }

  it("loads a league changed elsewhere again, keeping what's been entered", async () => {
    openAt(newSeasonPath(LEAGUE_ID));
    expect(await screen.findByText("Step 1 of 3: Name")).toBeInTheDocument();
    await toCreate();
    api.leagues[0]!.version = 5;
    await click("Create Season");
    expect(api.requests.find(({ path }) => path.endsWith("/seasons"))!.body).not.toHaveProperty("code");

    expect(await nameBox()).toHaveValue("Winter");
    expect(toasts).toEqual([expect.objectContaining({ title: "This League Was Updated Elsewhere" })]);
    await click("Next");
    await click("Next");
    await click("Create Season");
    expect(await screen.findByRole("heading", { name: "Winter Fixtures" })).toBeInTheDocument();
  });

  it("asks for another code if it's been used by now, or for one if the league's season has gone, keeping what's been entered", async () => {
    api.leagues = [fakeLeague({ seasons: [draftSeason([], { status: "complete", name: "Summer" })], seasonsAllowed: 1 })];
    openAt(newSeasonPath(LEAGUE_ID));
    await userEvent.type(await nameBox(), "Winter");
    await click("Next");
    await click("Next");
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: min } });
    // Someone else has created a season, and finished it.
    Object.assign(api.leagues[0]!, { seasonsAllowed: 0, version: 5 });
    await click("Create Season");
    expect(await screen.findByText("Step 1 of 4: Code")).toBeInTheDocument();

    const toTheEnd = async (code: string) => {
      await enterCode(code);
      expect(await nameBox()).toHaveValue("Winter");
      for (let i = 0; i < 2; i++) await click("Next");
    };
    await toTheEnd(LEAGUE_CODE);
    api.leagueCodes = ["L-NEW"];
    await click("Create Season");
    expect(await screen.findByText("This code can't be used. Check it, or ask for a new one.")).toBeInTheDocument();
    expect(toasts).toHaveLength(1);
    await userEvent.clear(screen.getByRole("textbox", { name: "Code" }));
    await toTheEnd("L-NEW");
    await click("Create Season");
    expect(await screen.findByRole("heading", { name: "Winter Fixtures" })).toBeInTheDocument();
  });

  it("says it couldn't be created if it's refused with no code asked for", async () => {
    openAt(newSeasonPath(LEAGUE_ID));
    await toCreate();
    api.fail("POST", /seasons$/, 403);
    await click("Create Season");
    await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Create the Season" })]));
    expect(button("Create Season")).toBeEnabled();
  });

  it("can be tried again if it fails", async () => {
    openAt(newSeasonPath(LEAGUE_ID));
    await toCreate();
    api.fail("POST", /seasons$/, 500);
    await click("Create Season");
    await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Create the Season" })]));
    await click("Create Season");
    expect(await screen.findByRole("heading", { name: "Winter Fixtures" })).toBeInTheDocument();
  });

  it("offers the draft there is instead", async () => {
    api.leagues = [fakeLeague({ seasons: [draftSeason()] })];
    openAt(newSeasonPath(LEAGUE_ID));
    expect(await screen.findByText(/^Winter is still a draft/)).toBeInTheDocument();
    await click("Back");
    await waitFor(() => expect(router.location).toBe("/leagues"));
    act(() => router.push(newSeasonPath(LEAGUE_ID)));
    await userEvent.click(await screen.findByRole("button", { name: "Edit its fixtures" }));
    expect(await screen.findByRole("heading", { name: "Winter Fixtures" })).toBeInTheDocument();
  });

  it("says why there can't be one: 50 already, someone else's league, or none", async () => {
    const seasons = Array.from({ length: 50 }, (_, n) => draftSeason([], { seasonId: `s${n}`, status: "complete" }));
    api.leagues = [fakeLeague({ seasons }), fakeLeague({ leagueId: "l2", creatorSubject: "sub-bob", seasons: [draftSeason([], { status: "live" })] })];
    openAt(newSeasonPath(LEAGUE_ID));
    expect(await screen.findByText(/has had 50 seasons/)).toBeInTheDocument();

    act(() => router.push(newSeasonPath("l2")));
    expect(await screen.findByText("Only a league's administrators can create its seasons.")).toBeInTheDocument();
    act(() => router.push(newSeasonPath("nobody")));
    expect(await screen.findByText("This league doesn't exist. It may have been deleted.")).toBeInTheDocument();
  });

  it("can try again to load the league", async () => {
    api.fail("GET", /^\/leagues\//, 500);
    openAt(newSeasonPath(LEAGUE_ID));
    expect(await screen.findByText("Couldn't load the league.")).toBeInTheDocument();
    await click("Try Again");
    expect(await nameBox()).toBeInTheDocument();
  });
});

describe("FixturesScreen", () => {
  const PATH = fixturesPath(LEAGUE_ID, SEASON_ID);
  const heading = (name = "Winter Fixtures") => screen.findByRole("heading", { name });
  const day = (name: string) => within(screen.getByRole("region", { name }));
  const matches = (name: string) => day(name).getAllByRole("listitem").map((item) => item.textContent);
  const stored = (division = 1) => api.leagues[0]!.seasons[0]!.divisions[division - 1]!;
  const choose = (label: string, team: string) => userEvent.selectOptions(screen.getByRole("combobox", { name: label }), team);
  const setDate = (value: string, label = "Date") => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const season = (...parameters: Parameters<typeof draftSeason>) => {
    api.leagues = [fakeLeague({ seasons: [draftSeason(...parameters)] })];
  };
  const open = async () => {
    openAt(PATH);
    await heading();
  };

  it("adds fixtures one after another on the same date, then on another, and saves them", async () => {
    season();
    await open();
    expect(screen.getByText("No fixtures yet.")).toBeInTheDocument();
    expect(screen.getByText("To go live, add fixtures to Division 1.")).toBeInTheDocument();
    expect(button("Save draft")).toBeDisabled();
    // The season's first day, to start with.
    expect(screen.getByLabelText("Date")).toHaveValue(MONDAY);

    expect(button("Add fixture")).toBeDisabled();
    await choose("Home team", "Anchor");
    // It can't play itself.
    expect(within(screen.getByRole("combobox", { name: "Away team" })).queryByRole("option", { name: "Anchor" })).not.toBeInTheDocument();
    await choose("Away team", "Bell");
    await click("Add fixture");

    expect(matches("Mon 5 Oct 2026")).toEqual(["Anchor v Bell"]);
    expect(screen.getByRole("combobox", { name: "Home team" })).toHaveFocus();
    expect(screen.getByRole("combobox", { name: "Home team" })).toHaveValue("");
    expect(screen.getByLabelText("Date")).toHaveValue(MONDAY);
    // Those playing already are listed last.
    const home = within(screen.getByRole("combobox", { name: "Home team" }));
    expect(home.getAllByRole("option").map((option) => option.textContent)).toEqual(["Home", "Crown", "Dolphin", "Anchor", "Bell"]);
    expect(within(home.getByRole("group", { name: "Already playing that day" })).getAllByRole("option")).toHaveLength(2);

    setDate(NEXT_MONDAY);
    await choose("Home team", "Crown");
    await choose("Away team", "Anchor");
    await click("Add fixture");
    expect(matches("Mon 12 Oct 2026")).toEqual(["Crown v Anchor"]);
    expect(screen.getByText("Fixtures per team: 1 each, except Anchor with 2 and Dolphin with 0.")).toBeInTheDocument();
    expect(screen.getByText("Unsaved changes to Division 1.")).toBeInTheDocument();

    await click("Save draft");
    await waitFor(() => expect(toasts).toEqual([{ title: "Draft Saved" }]));
    expect(stored().fixtures).toEqual([
      { fixtureId: expect.stringMatching(/^[\w-]{8}$/), date: MONDAY, homeId: "t1", awayId: "t2" },
      { fixtureId: expect.stringMatching(/^[\w-]{8}$/), date: NEXT_MONDAY, homeId: "t3", awayId: "t1" },
    ]);
    expect(button("Save draft")).toBeDisabled();
    expect(localStorage).toHaveLength(0);
  });

  it("swaps, changes and deletes a fixture, and can undo the last change", async () => {
    season([[MONDAY, "Anchor", "Bell"], [MONDAY, "Crown", "Dolphin"]]);
    await open();
    await click("Swap home and away: Anchor v Bell");
    expect(matches("Mon 5 Oct 2026")).toEqual(["Bell v Anchor", "Crown v Dolphin"]);

    await click("Delete Crown v Dolphin");
    expect(matches("Mon 5 Oct 2026")).toEqual(["Bell v Anchor"]);
    expect(screen.getByText("Crown v Dolphin deleted")).toBeInTheDocument();
    await click("Undo");
    expect(matches("Mon 5 Oct 2026")).toEqual(["Bell v Anchor", "Crown v Dolphin"]);
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();

    await click("Change Crown v Dolphin");
    const dialog = screen.getByRole("alertdialog", { name: "Change Fixture" });
    fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2030-01-01" } });
    expect(within(dialog).getByText("Choose a date within two years of the season's start")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Change" })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2026-09-28" } });
    await userEvent.selectOptions(within(dialog).getByRole("combobox", { name: "Away team" }), "Bell");
    await userEvent.click(within(dialog).getByRole("button", { name: "Change" }));
    expect(matches("Mon 28 Sept 2026")).toEqual(["Crown v Bell"]);
    expect(day("Mon 28 Sept 2026").getByText("Before the season starts, on Mon 5 Oct 2026")).toBeInTheDocument();
  });

  it("warns of a team playing twice on a date, but saves it", async () => {
    season([[MONDAY, "Anchor", "Bell"]]);
    await open();
    await choose("Home team", "Crown");
    await choose("Away team", "Bell");
    await click("Add fixture");
    expect(screen.getByText("Bell plays twice on this date")).toBeInTheDocument();
    await click("Save draft");
    await waitFor(() => expect(stored().fixtures).toHaveLength(2));
  });

  it("adds a break for everyone, in every division or one", async () => {
    season([[MONDAY, "Anchor", "Bell"]]);
    await open();
    await userEvent.click(screen.getByRole("tab", { name: "League break" }));
    setDate(NEXT_MONDAY);
    expect(button("Add break")).toBeDisabled();
    await userEvent.type(screen.getByRole("textbox", { name: "Title" }), "Christmas break");
    await userEvent.type(screen.getByRole("textbox", { name: /^Description/ }), "Back in January");
    await click("Add break");
    expect(matches("Mon 12 Oct 2026")).toEqual(["Christmas breakFree weekBack in January"]);
    expect(screen.getByText("Christmas break added to every division")).toBeInTheDocument();
    expect(screen.getByText("Unsaved changes to Divisions 1 and 2.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveFocus();
    // From both divisions.
    await click("Undo");
    expect(button("Save draft")).toBeDisabled();

    await userEvent.click(screen.getByRole("switch", { name: "Add to every division" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Title" }), "Singles");
    await click("Add break");
    await click("Save draft");
    await waitFor(() =>
      expect(stored().freeWeeks).toEqual([
        { kind: "break", freeWeekId: expect.stringMatching(/^[\w-]{8}$/), date: NEXT_MONDAY, title: "Singles", description: "" },
      ]),
    );
    expect(stored(2).freeWeeks).toBeUndefined();
  });

  it("adds a team's free week in place of its opponent", async () => {
    season([[MONDAY, "Anchor", "Bell"]]);
    await open();
    await choose("Home team", "Crown");
    await choose("Away team", "Free week");
    await click("Add free week");
    expect(matches("Mon 5 Oct 2026")).toEqual(["Crown · Free week", "Anchor v Bell"]);
    // Ready for the next match.
    expect(screen.getByRole("combobox", { name: "Home team" })).toHaveFocus();
    expect(button("Add fixture")).toBeDisabled();
    expect(screen.getByLabelText("Date")).toHaveValue(MONDAY);

    await choose("Home team", "Crown");
    await choose("Away team", "Free week");
    expect(screen.getByText("Crown already has a free week on this date")).toBeInTheDocument();
    expect(button("Add free week")).toBeDisabled();
    // A fixture that's there can't become one.
    await click("Change Anchor v Bell");
    expect(within(screen.getByRole("alertdialog")).queryByRole("option", { name: "Free week" })).not.toBeInTheDocument();
  });

  it("offers a free week to the one team left without a match on a date", async () => {
    season([[MONDAY, "Anchor", "Bell"], [NEXT_MONDAY, "Anchor", "Bell"], [NEXT_MONDAY, "Crown", "Anchor"]]);
    await open();
    // Two are left on the first date.
    expect(screen.getAllByText("has no match")).toHaveLength(1);
    await click("Add Dolphin's free week");
    expect(matches("Mon 12 Oct 2026")).toEqual(["Dolphin · Free week", "Anchor v Bell", "Crown v Anchor"]);
    expect(screen.queryByText("has no match")).not.toBeInTheDocument();
    expect(screen.getByText("Unsaved changes to Division 1.")).toBeInTheDocument();
    await click("Undo");
    expect(button("Add Dolphin's free week")).toBeInTheDocument();
  });

  it("changes, moves and deletes free weeks, even once the season is live", async () => {
    season([[MONDAY, "Anchor", "Bell"]], { status: "live" });
    stored().freeWeeks = [
      { kind: "break", freeWeekId: "week-001", date: NEXT_MONDAY, title: "Singles", description: "" },
      { kind: "team", freeWeekId: "week-002", date: NEXT_MONDAY, teamId: "t3" },
    ];
    await open();
    expect(screen.getByRole("form", { name: "Add a free week" })).toBeInTheDocument();
    expect(screen.getByLabelText("Date")).toHaveValue("");
    expect(screen.queryByRole("tab", { name: "Match" })).not.toBeInTheDocument();
    setDate(MONDAY);
    await choose("Team", "Dolphin");
    await click("Add free week");
    expect(matches("Mon 5 Oct 2026")).toEqual(["Dolphin · Free week", "Anchor v Bell"]);
    // Now only Crown is left.
    await click("Add Crown's free week");
    await click("Delete Dolphin's free week");
    await userEvent.click(day("Mon 5 Oct 2026").getByRole("button", { name: "Change Crown's free week" }));
    const team = within(screen.getByRole("alertdialog", { name: "Change Free Week" }));
    await userEvent.selectOptions(team.getByRole("combobox", { name: "Team" }), "Dolphin");
    await userEvent.click(team.getByRole("button", { name: "Change" }));
    expect(matches("Mon 5 Oct 2026")).toEqual(["Dolphin · Free week", "Anchor v Bell"]);
    await click("Delete Dolphin's free week");

    await click("Change Singles");
    const dialog = within(screen.getByRole("alertdialog", { name: "Change Break" }));
    await userEvent.clear(dialog.getByRole("textbox", { name: "Title" }));
    expect(dialog.getByRole("button", { name: "Change" })).toBeDisabled();
    await userEvent.type(dialog.getByRole("textbox", { name: "Title" }), "Pairs");
    await userEvent.click(dialog.getByRole("button", { name: "Change" }));
    expect(matches("Mon 12 Oct 2026")).toEqual(["PairsFree week", "Crown · Free week"]);

    await click("Move day: Mon 12 Oct 2026");
    setDate("2026-10-19", "New date");
    await click("Move 2 Free Weeks");
    expect(matches("Mon 19 Oct 2026")).toHaveLength(2);
    await click("Delete Crown's free week");
    expect(screen.getByText("Crown's free week deleted")).toBeInTheDocument();
    await click("Save changes");
    await waitFor(() =>
      expect(stored().freeWeeks).toEqual([{ kind: "break", freeWeekId: "week-001", date: "2026-10-19", title: "Pairs", description: "" }]),
    );
  });

  it("moves a match day, alone or with every later one", async () => {
    season([[MONDAY, "Anchor", "Bell"], [NEXT_MONDAY, "Bell", "Anchor"]]);
    await open();
    await click("Move day: Mon 5 Oct 2026");
    expect(button("Move 1 Fixture")).toBeDisabled();
    setDate("2026-10-06", "New date");
    await click("Move 1 Fixture");
    expect(matches("Tue 6 Oct 2026")).toEqual(["Anchor v Bell"]);
    expect(screen.getByText("1 fixture moved")).toBeInTheDocument();

    await click("Move day: Tue 6 Oct 2026");
    await userEvent.click(screen.getByRole("tab", { name: "And all later dates" }));
    setDate("2026-10-13", "New date");
    await click("Move 2 Fixtures");
    expect(matches("Tue 13 Oct 2026")).toEqual(["Anchor v Bell"]);
    expect(matches("Mon 19 Oct 2026")).toEqual(["Bell v Anchor"]);
  });

  it("goes live, saving every division's changes first, after which only dates change", async () => {
    season([[MONDAY, "Anchor", "Bell"]]);
    await open();
    await click("Swap home and away: Anchor v Bell");
    await userEvent.click(screen.getByRole("tab", { name: /Division\s2/ }));
    // Another division's change can't be undone from here.
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    await click("Swap home and away: Eagle v Fox");
    expect(screen.getByText("Unsaved changes to Divisions 1 and 2.")).toBeInTheDocument();

    await click("Go live");
    const dialog = screen.getByRole("alertdialog", { name: "Go Live with Winter?" });
    expect(dialog).toHaveTextContent("Your changes will be saved.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Go Live" }));

    expect(await screen.findByRole("heading", { name: "Eastwick Darts" })).toBeInTheDocument();
    expect(toasts).toEqual([{ title: "Winter Is Live" }]);
    expect(api.leagues[0]!.seasons[0]!.status).toBe("live");
    expect([stored(1), stored(2)].map(({ fixtures }) => fixtures[0]!.homeId)).toEqual(["t2", "t2"]);

    act(() => router.push(PATH));
    expect(await screen.findByText("This season is live, so its matches can only change date or venue. To postpone one with no new date yet, use the league's Fixtures. Free weeks can still be added and changed.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /Division\s2/ }));
    expect(screen.queryByRole("form", { name: "Add a fixture" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Swap|Delete|Go live)/ })).not.toBeInTheDocument();

    await click("Change Fox v Eagle");
    const change = within(screen.getByRole("alertdialog", { name: "Change Date or Venue" }));
    expect(change.queryByRole("combobox")).not.toBeInTheDocument();
    fireEvent.change(change.getByLabelText("Date"), { target: { value: NEXT_MONDAY } });
    await userEvent.click(change.getByRole("button", { name: "Change" }));
    await click("Save changes");
    await waitFor(() => expect(stored(2).fixtures[0]!.date).toBe(NEXT_MONDAY));
    expect(toasts.at(-1)).toEqual({ title: "Changes Saved" });
  });

  it("puts a draft's match at a neutral venue (D51)", async () => {
    season([[MONDAY, "Anchor", "Bell"], [MONDAY, "Crown", "Dolphin"]]);
    await open();
    await click("Change Anchor v Bell");
    const dialog = within(screen.getByRole("alertdialog", { name: "Change Fixture" }));
    await userEvent.click(dialog.getByRole("tab", { name: "Neutral venue" }));
    expect(dialog.getByRole("button", { name: "Change" })).toBeDisabled();
    await userEvent.type(await dialog.findByRole("textbox", { name: "New venue's name" }), "Town Hall");
    await userEvent.click(dialog.getByRole("button", { name: "Change" }));
    expect(matches("Mon 5 Oct 2026")).toEqual(["Anchor v BellNeutral venue: Town Hall", "Crown v Dolphin"]);
    // Another match can be there too, before it's saved.
    await click("Change Crown v Dolphin");
    const other = within(screen.getByRole("alertdialog", { name: "Change Fixture" }));
    await userEvent.click(other.getByRole("tab", { name: "Neutral venue" }));
    await waitFor(() => expect(other.getByRole("combobox", { name: "Neutral venue" })).toBeEnabled());
    await userEvent.selectOptions(other.getByRole("combobox", { name: "Neutral venue" }), "Town Hall");
    await userEvent.click(other.getByRole("button", { name: "Change" }));
    await click("Save draft");
    await waitFor(() => expect(stored().fixtures.map(({ venue }) => venue)).toEqual(["Town Hall", "Town Hall"]));
  });

  it("leaves out a removed team, whose matches can't change (D50)", async () => {
    season([[MONDAY, "Anchor", "Bell"], [MONDAY, "Anchor", "Crown"]], { status: "live" });
    stored().removed = { t2: "void" };
    await open();
    expect(matches("Mon 5 Oct 2026")).toEqual(["Anchor v Bell · Team removed", "Anchor v Crown"]);
    // It'd otherwise be twice.
    expect(screen.queryByText(/plays twice/)).not.toBeInTheDocument();
    expect(button("Add Dolphin's free week")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change Anchor v Bell" })).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Team" })).not.toHaveTextContent("Bell");
  });

  it("shows a postponed match, which a new date puts back among the others (D49)", async () => {
    season([[MONDAY, "Anchor", "Bell"]], { status: "live" });
    stored().fixtures[0]!.isPostponed = true;
    await open();
    expect(matches("Mon 5 Oct 2026")).toEqual(["Anchor v Bell Postponed"]);
    expect(screen.queryByRole("button", { name: /^Move day/ })).not.toBeInTheDocument();
    await click("Change Anchor v Bell");
    const dialog = within(screen.getByRole("alertdialog", { name: "Change Date or Venue" }));
    expect(dialog.getByRole("button", { name: "Change" })).toBeDisabled();
    fireEvent.change(dialog.getByLabelText("Date"), { target: { value: NEXT_MONDAY } });
    await userEvent.click(dialog.getByRole("button", { name: "Change" }));
    expect(matches("Mon 12 Oct 2026")).toEqual(["Anchor v Bell"]);
    await click("Save changes");
    await waitFor(() => expect(stored().fixtures[0]).toEqual({ fixtureId: "fixture1", date: NEXT_MONDAY, homeId: "t1", awayId: "t2" }));
  });

  it("can't go live while another season is", async () => {
    api.leagues = [fakeLeague({ seasons: [draftSeason([], { seasonId: "s0", name: "Summer", status: "live" }), draftSeason([[MONDAY, "Anchor", "Bell"]])] })];
    await open();
    expect(screen.getByText("Summer is live. Finish it before this one goes live.")).toBeInTheDocument();
    expect(button("Go live")).toBeDisabled();
  });

  it("keeps unsaved changes on the device, so leaving loses nothing", async () => {
    season([[MONDAY, "Anchor", "Bell"]]);
    await open();
    await click("Swap home and away: Anchor v Bell");
    await click("Close");
    await waitFor(() => expect(router.location).toBe("/leagues/eastwick"));

    act(() => router.push(PATH));
    await heading();
    expect(matches("Mon 5 Oct 2026")).toEqual(["Bell v Anchor"]);
    expect(button("Save draft")).toBeEnabled();
  });

  it("loads a division changed elsewhere again, dropping only its changes", async () => {
    season([[MONDAY, "Anchor", "Bell"]]);
    await open();
    await click("Swap home and away: Anchor v Bell");
    await userEvent.click(screen.getByRole("tab", { name: /Division\s2/ }));
    await click("Swap home and away: Eagle v Fox");
    Object.assign(stored(), { version: 2, fixtures: [] });
    await click("Save draft");

    expect(await screen.findByText("Unsaved changes to Division 2.")).toBeInTheDocument();
    expect(toasts.map(({ title }) => title)).toEqual(["This Season Was Updated Elsewhere", "These Fixtures Were Updated Elsewhere"]);
    expect(matches("Mon 5 Oct 2026")).toEqual(["Fox v Eagle"]);
    await userEvent.click(screen.getByRole("tab", { name: /Division\s1/ }));
    expect(screen.getByText("No fixtures yet.")).toBeInTheDocument();
  });

  it("can be tried again if saving or going live fails, saving what's left", async () => {
    season([[MONDAY, "Anchor", "Bell"]]);
    await open();
    await click("Swap home and away: Anchor v Bell");
    await userEvent.click(screen.getByRole("tab", { name: /Division\s2/ }));
    await click("Swap home and away: Eagle v Fox");
    api.fail("PUT", /divisions\/2\/fixtures$/, 500);
    await click("Save draft");
    await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Save the Fixtures" })]));
    // Division 1 was saved.
    expect(screen.getByText("Unsaved changes to Division 2.")).toBeInTheDocument();

    api.fail("PUT", /status$/, "network");
    await click("Go live");
    await click("Go Live");
    await waitFor(() => expect(toasts.at(-1)).toMatchObject({ title: "Couldn't Go Live" }));
    expect(stored(2).version).toBe(2);
    await click("Go live");
    expect(screen.getByRole("alertdialog")).not.toHaveTextContent("Your changes will be saved.");
    await click("Go Live");
    expect(await screen.findByRole("button", { name: "Manage" })).toBeInTheDocument();
  });

  it("only shows a finished season's", async () => {
    season([[MONDAY, "Anchor", "Bell"]], { status: "complete" });
    await open();
    expect(screen.getByText("This season has finished, so its fixtures can't change.")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /./ }).map((element) => element.textContent)).toEqual(["", "Close"]);
  });

  it("stops at 420 fixtures", async () => {
    season(Array.from({ length: 420 }, () => [MONDAY, "Anchor", "Bell"] as [string, string, string]));
    await open();
    expect(screen.getByText("A division can have at most 420 fixtures.")).toBeInTheDocument();
  });

  it("closes each dialog without changing anything", async () => {
    season([[MONDAY, "Anchor", "Bell"]]);
    await open();
    for (const name of ["Change Anchor v Bell", "Move day: Mon 5 Oct 2026", "Go live"]) {
      await click(name);
      await click("Cancel");
      await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    }
    await click("Go live");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(button("Save draft")).toBeDisabled();
    expect(api.requests.every(({ method }) => method === "GET")).toBe(true);
  });

  it("says when they can't be edited, and can try again to load them", async () => {
    api.leagues = [fakeLeague({ seasons: [draftSeason([], { status: "live" })], creatorSubject: "sub-bob" })];
    openAt(PATH);
    expect(await screen.findByText("Only a league's administrators can edit its fixtures.")).toBeInTheDocument();
    act(() => router.push(fixturesPath("nobody", SEASON_ID)));
    expect(await screen.findByText("This season doesn't exist. It may have been deleted.")).toBeInTheDocument();

    season();
    act(() => router.push(fixturesPath(LEAGUE_ID, "nothing")));
    expect(await screen.findByText("This season doesn't exist. It may have been deleted.")).toBeInTheDocument();
    api.fail("GET", /divisions\/2$/, 500);
    act(() => router.push(PATH));
    expect(await screen.findByText("Couldn't load the season.")).toBeInTheDocument();
    await click("Try Again");
    expect(await heading()).toBeInTheDocument();
  });
});
