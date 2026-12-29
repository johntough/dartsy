import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RETURN_TO_KEY } from "@/lib/return-to";
import { App } from "@/test/app";
import { amplifyAuthModule, api, draftSeason, fakeLeague, fakePlayOff, fakeResult, fakeTournament, LEAGUE_ID, resetFakes, router, SEASON_ID, session, toasts } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/components/amplify-provider", () => ({ default: ({ children }: { children: React.ReactNode }) => children }));

const HOME = "/leagues/eastwick";
const FIXTURES: [string, string, string][] = [
  ["2026-10-05", "Anchor", "Bell"],
  ["2026-10-05", "Crown", "Dolphin"],
  ["2026-10-12", "Bell", "Crown"],
  ["2026-10-19", "Dolphin", "Anchor"],
];

/** Alice's league with a live season: two of Division 1's four matches played, on Thu 8 Oct 2026. */
function liveSeason() {
  const season = draftSeason(FIXTURES, { status: "live" });
  season.divisions[0]!.results = {
    fixture1: fakeResult(7, 4, { oneEighties: [{ teamId: "t1", player: "Dave S", count: 2 }], checkouts: [{ teamId: "t2", player: "Bo", score: 121 }] }),
    fixture2: fakeResult(6, 6, { bestLegs: [{ teamId: "t3", player: "Cy", darts: 15 }] }),
  };
  return season;
}

beforeEach(() => {
  resetFakes();
  sessionStorage.clear();
  vi.useFakeTimers({ now: new Date("2026-10-08T12:00:00Z"), toFake: ["Date"] });
  api.leagues = [fakeLeague({ description: "Mondays\nat 8", seasons: [liveSeason()] })];
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => userEvent.click(button(name));
const chooseTab = (name: string | RegExp) => userEvent.click(screen.getByRole("tab", { name }));
const rows = () => screen.getAllByRole("row").slice(1).map((row) => Array.from(row.children, (cell) => cell.textContent));
const day = (name: string) => within(screen.getByRole("region", { name }));
const matches = (name: string) => day(name).getAllByRole("listitem").map((item) => item.textContent);
const season = () => api.leagues[0]!.seasons.find(({ seasonId }) => seasonId === SEASON_ID)!;
const asBob = () => (api.user = { ...api.user, idpSubject: "sub-bob" });

async function open(path = HOME, heading: string | RegExp = "Eastwick Darts") {
  router.reset(path);
  render(<App />);
  await screen.findByRole("heading", { name: heading });
}
/** Once its division has loaded. */
async function openHome(path = HOME) {
  await open(path);
  await waitFor(() => expect(screen.queryByRole("status", { name: /^Loading/ })).not.toBeInTheDocument());
}
const manage = async (item: string) => {
  await click("Manage");
  await click(item);
};

describe("a league's page", () => {
  it("opens on the table, with its detail hidden until it's asked for", async () => {
    await openHome();
    expect(screen.getByText(/^Mondays/)).toBeInTheDocument();
    expect(rows()).toEqual([
      ["1", "Anchor", "1", "1", "0", "0", "3"],
      ["2=", "Crown", "1", "0", "1", "0", "1"],
      ["2=", "Dolphin", "1", "0", "1", "0", "1"],
      ["4", "Bell", "1", "0", "0", "1", "0"],
    ]);
    await click("View detail");
    expect(rows()[0]).toEqual(["1", "Anchor", "1", "1", "0", "0", "7", "4", "+3", "3"]);
    expect(screen.getByText(/D drawn/)).toBeInTheDocument();

    // Kept while moving about.
    await chooseTab(/Division\s2/);
    await waitFor(() => expect(rows()[0]).toEqual(["1=", "Eagle", "0", "0", "0", "0", "0", "0", "0", "0"]));
    await click("Hide detail");
    expect(rows()[0]).toHaveLength(7);
    expect(router.location).toBe(`${HOME}?division=2`);
  });

  it("has no draws where there can't be any", async () => {
    api.leagues[0]!.setup.rules[0] = { bestOf: 11, win: 3, draw: null };
    season().divisions[0]!.results = {};
    await openHome();
    expect(rows()[0]).toHaveLength(6);
    await click("View detail");
    expect(screen.queryByText(/D drawn/)).not.toBeInTheDocument();
  });

  it("splits matches into fixtures and results", async () => {
    asBob();
    await openHome();
    await chooseTab("Fixtures");
    expect(matches("Mon 12 Oct")).toEqual(["BellvCrown"]);
    expect(day("Mon 12 Oct").getByText("Next")).toBeInTheDocument();
    expect(matches("Mon 19 Oct")).toEqual(["DolphinvAnchor"]);
    await chooseTab("Results");
    expect(matches("Mon 5 Oct")).toEqual(["Anchor7 – 4Bell", "Crown6 – 6Dolphin"]);
    expect(router.location).toBe(`${HOME}?tab=results`);
    // Only administrators can change anything.
    expect(screen.queryByRole("button", { name: /result|Manage|Enter/ })).not.toBeInTheDocument();
  });

  it("shows free weeks in the fixtures until their date has gone, then in the results", async () => {
    season().divisions[0]!.freeWeeks = [
      { kind: "break", freeWeekId: "week-001", date: "2026-10-08", title: "League singles", description: "At the Anchor" },
      { kind: "team", freeWeekId: "week-002", date: "2026-10-12", teamId: "t1" },
    ];
    await openHome(`${HOME}?tab=fixtures`);
    expect(day("Thu 8 Oct").getByText("League singles")).toBeInTheDocument();
    expect(day("Thu 8 Oct").getByText("At the Anchor")).toBeInTheDocument();
    expect(day("Thu 8 Oct").queryByText(/Next|Overdue/)).not.toBeInTheDocument();
    expect(matches("Mon 12 Oct")).toEqual(["BellEnterCrown", "Anchor · Free week"]);
    await chooseTab("Results");
    expect(screen.queryByText("League singles")).not.toBeInTheDocument();

    vi.setSystemTime(new Date("2026-10-13T12:00:00Z"));
    await chooseTab("Fixtures");
    expect(screen.queryByText("League singles")).not.toBeInTheDocument();
    // The match is still to be scored, but the free week has been.
    expect(matches("Mon 12 Oct")).toEqual(["BellEnterCrown"]);
    await chooseTab("Results");
    expect(screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"))).toEqual(expect.arrayContaining(["Mon 12 Oct", "Thu 8 Oct", "Mon 5 Oct"]));
    expect(matches("Mon 12 Oct")).toEqual(["Anchor · Free week"]);
    expect(day("Thu 8 Oct").getByText("League singles")).toBeInTheDocument();
  });

  it("keeps an overdue match at the top", async () => {
    vi.setSystemTime(new Date("2026-10-13T12:00:00Z"));
    await openHome(`${HOME}?tab=fixtures`);
    expect(day("Mon 12 Oct").getByText("Overdue")).toBeInTheDocument();
    expect(day("Mon 19 Oct").getByText("Next")).toBeInTheDocument();
  });

  it("lists the stats, ten at first", async () => {
    await openHome(`${HOME}?tab=stats`);
    expect(within(screen.getByRole("region", { name: "Most 180s" })).getByRole("listitem")).toHaveTextContent("1Dave S Anchor2");
    expect(within(screen.getByRole("region", { name: "Best legs (darts)" })).getByRole("listitem")).toHaveTextContent("1Cy Crown15");

    season().divisions[0]!.results = {
      fixture1: fakeResult(7, 4, { checkouts: Array.from({ length: 12 }, (_, index) => ({ teamId: "t1", player: `P${index}`, score: 100 + index })) }),
    };
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await screen.findByRole("button", { name: "Show all 12" });
    await click("Show all 12");
    const finishes = within(screen.getByRole("region", { name: "Highest finishes" }));
    expect(finishes.getAllByRole("listitem")).toHaveLength(12);
    await click("Show the top 10");
    expect(finishes.getAllByRole("listitem")).toHaveLength(10);
    expect(within(screen.getByRole("region", { name: "Most 180s" })).getByText("None yet.")).toBeInTheDocument();

    await chooseTab(/Division\s2/);
    expect(await screen.findByText("No 180s, high checkouts or best legs yet.")).toBeInTheDocument();
  });

  it("shows a past season, and what it never played", async () => {
    const past = { ...draftSeason(FIXTURES.slice(0, 1), { seasonId: "past", name: "Summer", startDate: "2026-04-06", status: "complete" }) };
    api.leagues[0]!.seasons.unshift(past);
    await openHome(`${HOME}?tab=fixtures`);
    const picker = screen.getByRole("combobox", { name: "Season" });
    expect(within(picker).getAllByRole("option").map((option) => option.textContent)).toEqual(["Winter · Live", "Summer · Finished"]);
    await userEvent.selectOptions(picker, "Summer · Finished");
    expect(await screen.findByText("These matches weren't played.")).toBeInTheDocument();
    expect(router.location).toBe(`${HOME}?season=past&tab=fixtures`);
    expect(screen.queryByRole("button", { name: /^Enter/ })).not.toBeInTheDocument();
    await chooseTab("Results");
    expect(screen.getByText("No results yet.")).toBeInTheDocument();
  });

  it("goes back to the list, and shares its link", async () => {
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await openHome();
    await click("Share");
    await waitFor(() => expect(toasts).toEqual([{ title: "Link Copied", description: "Anyone can open it." }]));
    expect(writeText.mock.lastCall![0]).toMatch(/\/leagues\/eastwick$/);
    api.leagues[0]!.isPublic = false;
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(async () => {
      await click("Share");
      expect(toasts.at(-1)).toMatchObject({ description: "Anyone signed in to Dartsy can open it." });
    });
    await click("Back to Leagues");
    await waitFor(() => expect(router.location).toBe("/leagues"));
  });

  it("can try again if it or a division can't be loaded, and says if there's none", async () => {
    api.fail("GET", /^\/leagues\/eastwick$/, 500);
    await open(HOME, "League");
    await screen.findByRole("button", { name: "Try again" });
    await click("Try again");
    await screen.findByRole("heading", { name: "Eastwick Darts" });
    await waitFor(() => expect(rows()).toHaveLength(4));
    api.fail("GET", /divisions\/2$/, "network");
    await chooseTab(/Division\s2/);
    expect(await screen.findByText("This division couldn't be loaded.")).toBeInTheDocument();
    await click("Try again");
    await waitFor(() => expect(rows()).toHaveLength(2));

    act(() => router.push("/leagues/nobody"));
    expect(await screen.findByText(/^This league isn't available. It may have been deleted/)).toBeInTheDocument();
  });
});

describe("a league's page without signing in", () => {
  beforeEach(() => {
    session.token = undefined;
  });

  it("is the same, with no bar and nothing to change, and asks for nothing that needs an account", async () => {
    await openHome(`${HOME}?tab=results`);
    expect(matches("Mon 5 Oct")).toEqual(["Anchor7 – 4Bell", "Crown6 – 6Dolphin"]);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Manage|Back|change/ })).not.toBeInTheDocument();
    expect(api.requests.every(({ path }) => path.startsWith("/public/leagues/"))).toBe(true);

    await click("Login");
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(`${HOME}?tab=results`);
    expect(amplifyAuthModule.signInWithRedirect).toHaveBeenCalledTimes(1);
  });

  it("invites them to play, which leads to Practice", async () => {
    await openHome();
    expect(screen.getByRole("heading", { name: "Practise for your next match" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/privacy");
    await click("Sign in to play");
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe("/practice");
  });

  it("says the same of a private league as of none", async () => {
    api.leagues[0]!.isPublic = false;
    await open(HOME, "League");
    expect(await screen.findByText("This league isn't available. If you have an account, log in to check.")).toBeInTheDocument();
    await click("Log in to check");
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(HOME);
    act(() => router.push("/leagues/nobody"));
    await waitFor(() => expect(screen.getByText("This league isn't available. If you have an account, log in to check.")).toBeInTheDocument());
  });

  it("is never shown to a player who's still being loaded, but is if they can't be", async () => {
    session.token = "token";
    const release = api.hold("GET", /^\/user\/me$/);
    router.reset(HOME);
    render(<App />);
    await waitFor(() => expect(api.requests).toHaveLength(1));
    expect(screen.queryByText("Dartsy")).not.toBeInTheDocument();
    api.fail("GET", /^\/user\/me$/, 500);
    release();
    // Loaded: the player's own page.
    expect(await screen.findByRole("navigation", { name: "Sections" })).toBeInTheDocument();
  });
});

describe("entering a result", () => {
  const dialog = () => within(screen.getByRole("dialog"));
  const games = (team: string) => dialog().getByRole("textbox", { name: `${team}'s games` });
  const inDialog = (name: string | RegExp) => userEvent.click(dialog().getByRole("button", { name }));
  const type = async (team: string, text: string) => {
    await userEvent.click(games(team));
    await userEvent.keyboard(text);
  };

  it("moves the match to Results, with its stats", async () => {
    await openHome(`${HOME}?tab=fixtures`);
    await click("Enter result: Bell v Crown");
    expect(screen.getByRole("dialog", { name: "Enter Result: Bell v Crown" })).toBeInTheDocument();
    expect(dialog().getByText("A win takes 7 games. A draw is 6–6.")).toBeInTheDocument();
    expect(dialog().getByRole("button", { name: "Save Result" })).toBeDisabled();
    await type("Bell", "7");
    await inDialog("One game more for Crown");
    await inDialog("One game more for Crown");
    await inDialog("One game fewer for Crown");
    expect(games("Crown")).toHaveValue("1");

    await inDialog("Add 180s");
    expect(dialog().getByText("Add or cancel the entry above first.")).toBeInTheDocument();
    expect(dialog().getByRole("button", { name: "Save Result" })).toBeDisabled();
    // Bell's own player this season.
    await inDialog("Bo");
    expect(dialog().getByRole("textbox", { name: "Player" })).toHaveValue("Bo");
    await inDialog("Add");
    await inDialog("Add a high checkout");
    await userEvent.click(dialog().getByRole("tab", { name: "Crown" }));
    await userEvent.type(dialog().getByRole("textbox", { name: "Player" }), "Cy");
    await userEvent.type(dialog().getByRole("textbox", { name: "Checkout" }), "169");
    expect(dialog().getByText("169 can't be checked out")).toBeInTheDocument();
    expect(dialog().getByRole("button", { name: "Add" })).toBeDisabled();
    await userEvent.clear(dialog().getByRole("textbox", { name: "Checkout" }));
    await userEvent.type(dialog().getByRole("textbox", { name: "Checkout" }), "110{Enter}");
    await inDialog("Add a best leg");
    await userEvent.click(within(dialog().getByRole("form", { name: "Add a best leg" })).getByRole("button", { name: "Cancel" }));
    await inDialog("Save Result");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("region", { name: "Mon 12 Oct" })).not.toBeInTheDocument();
    await chooseTab("Results");
    expect(matches("Mon 12 Oct")).toEqual(["Bell7 – 1Crown"]);
    expect(season().divisions[0]!.results!.fixture3).toMatchObject({
      score: { home: 7, away: 1 },
      oneEighties: [{ teamId: "t2", player: "Bo", count: 1 }],
      checkouts: [{ teamId: "t3", player: "Cy", score: 110 }],
      bestLegs: [],
    });
  });

  it("corrects one, saying who last changed it, and clears one", async () => {
    await openHome(`${HOME}?tab=results`);
    await click("7 – 4, change result: Anchor v Bell");
    expect(dialog().getByText("Last changed by Alice, Tue 6 Oct.")).toBeInTheDocument();
    await inDialog("Remove Dave S, × 2");
    await type("Bell", "5");
    await inDialog("Save Result");
    await waitFor(() => expect(matches("Mon 5 Oct")[0]).toBe("Anchor7 – 5Bell"));
    expect(season().divisions[0]!.results!.fixture1!.oneEighties).toEqual([]);

    await click("7 – 5, change result: Anchor v Bell");
    await inDialog("Clear this result");
    await inDialog("Keep It");
    await inDialog("Clear this result");
    await inDialog("Clear Result");
    await waitFor(() => expect(matches("Mon 5 Oct")).toEqual(["Crown6 – 6Dolphin"]));
    await chooseTab("Fixtures");
    expect(day("Mon 5 Oct").getByText("Overdue")).toBeInTheDocument();
  });

  it("shows the one entered elsewhere first, instead", async () => {
    await openHome(`${HOME}?tab=fixtures`);
    await click("Enter result: Bell v Crown");
    await type("Bell", "7");
    season().divisions[0]!.results!.fixture3 = fakeResult(3, 7, { changedBy: "Morgan" });
    await inDialog("Save Result");
    expect(await screen.findByText(/^Last changed by Morgan/)).toBeInTheDocument();
    expect([games("Bell"), games("Crown")].map((input) => (input as HTMLInputElement).value)).toEqual(["3", "7"]);
    expect(toasts).toEqual([expect.objectContaining({ title: "This League Was Updated Elsewhere" })]);
    await inDialog("Cancel");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps what's been entered if it can't be saved", async () => {
    await openHome(`${HOME}?tab=fixtures`);
    await click("Enter result: Bell v Crown");
    await type("Bell", "7");
    api.fail("PUT", /result$/, 500);
    await inDialog("Save Result");
    await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Save the Result" })]));
    expect(games("Bell")).toHaveValue("7");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("a match that can't be played on its date (D49)", () => {
  const dialog = () => within(screen.getByRole("alertdialog", { name: "Change Match" }));
  const press = (name: string) => userEvent.click(dialog().getByRole("button", { name }));
  const setDate = (value: string) => fireEvent.change(dialog().getByLabelText("New date"), { target: { value } });
  const stored = () => season().divisions[0]!.fixtures.find(({ fixtureId }) => fixtureId === "fixture3");
  const BELL_CROWN = "Change date or venue: Bell v Crown";

  it("is postponed, shown as such to everyone, then rearranged once there's a date", async () => {
    await openHome(`${HOME}?tab=fixtures`);
    await click(BELL_CROWN);
    expect(dialog().getByText("Bell v Crown, on Mon 12 Oct 2026.")).toBeInTheDocument();
    await userEvent.click(dialog().getByRole("tab", { name: "Postpone" }));
    api.fail("PUT", /fixtures$/, 500);
    await press("Postpone");
    await waitFor(() => expect(toasts.at(-1)).toMatchObject({ title: "Couldn't Postpone the Match" }));
    await press("Postpone");
    await waitFor(() => expect(matches("Mon 12 Oct")).toEqual(["BellPostponedCrown"]));
    expect(toasts.at(-1)).toEqual({ title: "Match Postponed" });
    expect(day("Mon 19 Oct").getByText("Next")).toBeInTheDocument();

    await click(BELL_CROWN);
    expect(dialog().getByText("Bell v Crown, postponed from Mon 12 Oct 2026.")).toBeInTheDocument();
    expect(dialog().queryByRole("tab", { name: "Postpone" })).not.toBeInTheDocument();
    expect(dialog().getByRole("button", { name: "Rearrange" })).toBeDisabled();
    setDate("2026-11-02");
    await press("Rearrange");
    await waitFor(() => expect(matches("Mon 2 Nov")).toEqual(["BellEnterCrown"]));
    expect(toasts.at(-1)).toEqual({ title: "Match Rearranged" });
    expect(screen.queryByText("Postponed")).not.toBeInTheDocument();
    expect(stored()).toEqual({ fixtureId: "fixture3", date: "2026-11-02", homeId: "t2", awayId: "t3" });
  });

  it("is rearranged at once if the date's known, saying what to check", async () => {
    season().divisions[0]!.freeWeeks = [{ kind: "team", freeWeekId: "week-001", date: "2026-10-26", teamId: "t2" }];
    await openHome(`${HOME}?tab=fixtures`);
    await click(BELL_CROWN);
    setDate("2026-10-12");
    expect(dialog().getByRole("button", { name: "Rearrange" })).toBeDisabled();
    setDate("2026-10-05");
    expect(dialog().getByText("Bell plays twice on this date")).toBeInTheDocument();
    expect(dialog().getByText("Crown plays twice on this date")).toBeInTheDocument();
    setDate("2026-10-26");
    expect(dialog().getByText("Bell has a free week, but plays on this date")).toBeInTheDocument();
    setDate("2026-10-19");
    expect(dialog().queryByText(/twice/)).not.toBeInTheDocument();
    await press("Rearrange");
    await waitFor(() => expect(matches("Mon 19 Oct")).toHaveLength(2));
  });

  it("is moved to a neutral venue, which everyone's told, and back (D51)", async () => {
    await openHome(`${HOME}?tab=fixtures`);
    await click(BELL_CROWN);
    const pick = (name: string) => userEvent.click(dialog().getByRole("tab", { name }));
    await pick("Venue");
    expect(dialog().getByRole("tab", { name: "Home team's" })).toHaveAttribute("aria-selected", "true");
    expect(dialog().getByRole("button", { name: "Change Venue" })).toBeDisabled();
    await pick("Neutral venue");
    expect(dialog().getByRole("button", { name: "Change Venue" })).toBeDisabled();
    await userEvent.type(await dialog().findByRole("textbox", { name: "New venue's name" }), "Town Hall ");
    await press("Change Venue");
    await waitFor(() => expect(matches("Mon 12 Oct")).toEqual(["BellEnterCrownNeutral venue: Town Hall"]));
    expect(toasts.at(-1)).toEqual({ title: "Venue Changed" });

    await click(BELL_CROWN);
    await pick("Venue");
    await waitFor(() => expect(dialog().getByRole("combobox", { name: "Neutral venue" })).toHaveValue("Town Hall"));
    await pick("Home team's");
    await press("Change Venue");
    await waitFor(() => expect(matches("Mon 12 Oct")).toEqual(["BellEnterCrown"]));
  });

  it("can be left as it is", async () => {
    await openHome(`${HOME}?tab=fixtures`);
    await click(BELL_CROWN);
    await press("Cancel");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("is only shown as postponed to anyone else", async () => {
    asBob();
    season().divisions[0]!.fixtures = season().divisions[0]!.fixtures.map((match) => ({ ...match, isPostponed: true as const }));
    await openHome(`${HOME}?tab=fixtures`);
    expect(matches("Mon 12 Oct")).toEqual(["BellPostponedCrown"]);
    expect(screen.queryByRole("button", { name: /^Rearrange/ })).not.toBeInTheDocument();
  });
});

describe("play-offs between named divisions (D52)", () => {
  it("say their names, and group the teams by them", async () => {
    season().status = "complete";
    season().divisionNames = ["Gold", ""];
    season().playOffs = [fakePlayOff("1/t1", "2/t1")];
    await openHome(`${HOME}?tab=fixtures`);
    expect(screen.getByText(/Best of 13 · Gold v Division 2$/)).toBeInTheDocument();
    await click("Add a play-off");
    const teams = within(within(screen.getByRole("alertdialog")).getByRole("combobox", { name: "Home team" }));
    await waitFor(() => expect(teams.getAllByRole("group").map((group) => group.getAttribute("label"))).toEqual(["Gold", "Division 2"]));
  });
});

describe("divisions with different formats (D53)", () => {
  it("each have their own table and scores", async () => {
    api.leagues[0]!.setup.rules[1] = { bestOf: 7, win: 2, draw: null };
    await openHome();
    expect(screen.getByRole("columnheader", { name: /^D/ })).toBeInTheDocument();
    await chooseTab(/Division\s2/);
    await waitFor(() => expect(screen.queryByRole("columnheader", { name: /^D/ })).not.toBeInTheDocument());
    await chooseTab("Fixtures");
    await click("Enter result: Eagle v Fox");
    expect(screen.getByText(/best of 7/i)).toBeInTheDocument();
  });
});

describe("choosing a neutral venue (D51)", () => {
  const dialog = () => within(screen.getByRole("alertdialog"));
  const pick = (name: string) => userEvent.click(dialog().getByRole("tab", { name }));
  const list = () => dialog().getByRole("combobox", { name: "Neutral venue" });
  const options = () => within(list()).getAllByRole("option").map((option) => option.textContent);
  const venueOf = (index: number) => season().divisions[0]!.fixtures[index]!.venue;
  const openVenue = async () => {
    await openHome(`${HOME}?tab=fixtures`);
    await click("Change date or venue: Bell v Crown");
    await pick("Venue");
    await pick("Neutral venue");
  };

  beforeEach(() => {
    api.tournaments = [fakeTournament({ venueName: "The Plough" })];
    season().divisions[1]!.fixtures[0]!.venue = "Town Hall";
    season().playOffs = [fakePlayOff("1/t1", "1/t2", { venue: "the plough" }), fakePlayOff("1/t1", "1/t3", { playOffId: "playoff2", venue: "Annexe" })];
  });

  it("lists those tournaments and the season's matches have been at, to choose one", async () => {
    await openVenue();
    await waitFor(() => expect(list()).toBeEnabled());
    expect(options()).toEqual(["Choose a venue", "Annexe", "The Plough", "Town Hall", "Add new venue…"]);
    expect(dialog().queryByRole("textbox")).not.toBeInTheDocument();
    expect(dialog().getByRole("button", { name: "Change Venue" })).toBeDisabled();
    await userEvent.selectOptions(list(), "The Plough");
    await userEvent.click(dialog().getByRole("button", { name: "Change Venue" }));
    await waitFor(() => expect(venueOf(2)).toBe("The Plough"));
  });

  it("adds a new one, unless it's in the list by another spelling", async () => {
    await openVenue();
    await waitFor(() => expect(list()).toBeEnabled());
    await userEvent.selectOptions(list(), "Add new venue…");
    const name = dialog().getByRole("textbox", { name: "New venue's name" });
    expect(name).toHaveFocus();
    expect(dialog().getByRole("button", { name: "Change Venue" })).toBeDisabled();
    await userEvent.type(name, "Sports Club");
    // Back to the list, then to another.
    await userEvent.selectOptions(list(), "Annexe");
    expect(dialog().queryByRole("textbox")).not.toBeInTheDocument();
    await userEvent.selectOptions(list(), "Add new venue…");
    await userEvent.type(dialog().getByRole("textbox"), "town hall");
    expect(dialog().getByRole("textbox")).toHaveValue("town hall");
    await userEvent.click(dialog().getByRole("button", { name: "Change Venue" }));
    await waitFor(() => expect(venueOf(2)).toBe("Town Hall"));
  });

  it("can still add one if they can't be loaded", async () => {
    api.fail("GET", /^\/venues/, 500);
    await openVenue();
    await waitFor(() => expect(options()).toEqual(["Choose a venue", "Annexe", "the plough", "Town Hall", "Add new venue…"]));
  });
});

describe("removing a team (D50)", () => {
  const dialog = () => within(screen.getByRole("alertdialog"));
  const press = (name: string) => userEvent.click(dialog().getByRole("button", { name }));
  const remove = async (name: string) => {
    await manage("Remove a team");
    await userEvent.selectOptions(dialog().getByRole("combobox", { name: "Team" }), name);
  };

  it("voids its matches and results, and all of it comes back if it's put back", async () => {
    await openHome();
    const before = rows();
    await manage("Remove a team");
    expect(dialog().getByRole("button", { name: "Remove Team" })).toBeDisabled();
    expect(dialog().getByRole("switch", { name: "Remove its results too" })).toBeChecked();
    await userEvent.selectOptions(dialog().getByRole("combobox", { name: "Team" }), "Bell");
    expect(dialog().getByText(/^Bell has played 1 match\. Results against it will be void/)).toBeInTheDocument();
    await press("Remove Team");
    await waitFor(() => expect(rows().map((cells) => [cells[1], cells.at(-1)])).toEqual([["Crown", "1"], ["Dolphin", "1"], ["Anchor", "0"]]));
    expect(toasts.at(-1)).toEqual({ title: "Bell Has Been Removed" });
    expect(screen.getByText("Bell left during the season. Its results are void.")).toBeInTheDocument();
    await chooseTab("Results");
    expect(matches("Mon 5 Oct")).toEqual(["AnchorVoidBell", "Crown6 – 6Dolphin"]);
    await chooseTab("Fixtures");
    expect(matches("Mon 12 Oct")).toEqual(["BellVoidCrown"]);
    expect(day("Mon 12 Oct").queryByRole("button")).not.toBeInTheDocument();
    expect(day("Mon 19 Oct").getByText("Next")).toBeInTheDocument();
    await chooseTab("Stats");
    expect(screen.queryByText("Dave S")).not.toBeInTheDocument();

    await chooseTab("Table");
    await manage("Put a team back");
    await press("Put Back");
    await waitFor(() => expect(rows()).toEqual(before));
    expect(toasts.at(-1)).toEqual({ title: "Bell Is Back" });
    expect(screen.queryByText(/left during the season/)).not.toBeInTheDocument();
  });

  it("can keep its results", async () => {
    await openHome();
    const before = rows();
    await remove("Bell");
    await userEvent.click(dialog().getByRole("switch"));
    expect(dialog().getByText(/^Bell has played 1 match\. Its results will still count/)).toBeInTheDocument();
    api.fail("PUT", /removal$/, 500);
    await press("Remove Team");
    await waitFor(() => expect(toasts.at(-1)).toMatchObject({ title: "Couldn't Remove the Team" }));
    await press("Remove Team");
    expect(await screen.findByText("Bell left during the season. Its results still count.")).toBeInTheDocument();
    expect(rows()).toEqual(before);
    await chooseTab("Results");
    expect(matches("Mon 5 Oct")).toEqual(["Anchor7 – 4Bell", "Crown6 – 6Dolphin"]);
  });

  it("puts back the one that's chosen, which a draft needs first", async () => {
    season().divisions[0]!.results = {};
    season().divisions[0]!.removed = { t2: "void", t3: "keep" };
    await openHome();
    await manage("Back to draft");
    expect(await screen.findByText("Bell was removed from it. Put it back first.")).toBeInTheDocument();
    expect(dialog().getByRole("button", { name: "Back to Draft" })).toBeDisabled();
    await press("Cancel");
    await manage("Put a team back");
    await userEvent.selectOptions(dialog().getByRole("combobox", { name: "Team" }), "Crown");
    await press("Put Back");
    await waitFor(() => expect(season().divisions[0]!.removed).toEqual({ t2: "void" }));
  });

  it("is offered only while the season is live", async () => {
    season().status = "complete";
    season().divisions[0]!.removed = { t2: "void" };
    await openHome();
    await click("Manage");
    expect(screen.queryByRole("button", { name: /Remove a team|Put a team back/ })).not.toBeInTheDocument();
  });
});

describe("play-offs (D48)", () => {
  const dialog = () => within(screen.getByRole("alertdialog"));
  const choose = async (label: string, option: string) => {
    const picker = dialog().getByRole("combobox", { name: label });
    await waitFor(() => expect(picker).toBeEnabled());
    await userEvent.selectOptions(picker, option);
  };
  const act = (name: string) => userEvent.click(dialog().getByRole("button", { name }));
  const pick = (name: string) => userEvent.click(dialog().getByRole("tab", { name }));
  const playOffs = () => within(screen.getByRole("region", { name: "Play-offs" }));

  /** Division 1's Crown and Dolphin are level on points and games. */
  beforeEach(() => {
    season().status = "complete";
  });

  it("is added for two level teams, and its result settles the table", async () => {
    await openHome();
    expect(rows().map((cells) => cells.slice(0, 2))).toEqual([["1", "Anchor"], ["2=", "Crown"], ["2=", "Dolphin"], ["4", "Bell"]]);
    await chooseTab("Fixtures");
    await click("Add a play-off");
    expect(dialog().getByRole("button", { name: "Add Play-Off" })).toBeDisabled();
    await choose("Home team", "Crown");
    expect(dialog().getByRole("combobox", { name: "Away team" })).not.toHaveTextContent("Crown");
    await choose("Away team", "Dolphin");
    expect(dialog().getByRole("combobox", { name: "Format" })).toHaveValue("13");
    expect(dialog().getByRole("button", { name: "Add Play-Off" })).toBeDisabled();
    await pick("Home team's");
    await act("Add Play-Off");
    await waitFor(() => expect(playOffs().getByText("Thu 8 Oct · Best of 13")).toBeInTheDocument());
    expect(toasts.at(-1)).toEqual({ title: "Play-Off Added" });

    await click("Enter result: Crown v Dolphin");
    // A season's name for one of its players.
    await click("Add 180s");
    expect(button("Cy")).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("form", { name: "Add 180s" })).getByRole("button", { name: "Cancel" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Dolphin's games" }), "7");
    await click("Save Result");
    await waitFor(() => expect(screen.queryByRole("region", { name: "Play-offs" })).not.toBeInTheDocument());
    await chooseTab("Results");
    expect(button("0 – 7, change result: Crown v Dolphin")).toBeInTheDocument();
    expect(screen.getByText("Select a play-off's score to correct it.")).toBeInTheDocument();
    // The season's own are fixed.
    expect(screen.queryByRole("button", { name: /change result: Anchor/ })).not.toBeInTheDocument();
    await chooseTab("Table");
    expect(rows().map((cells) => cells.slice(0, 2))).toEqual([["1", "Anchor"], ["2", "Dolphin"], ["3", "Crown"], ["4", "Bell"]]);
    expect(screen.getByText("Teams level on points are in order of their play-off.")).toBeInTheDocument();

    await chooseTab("Results");
    await click("0 – 7, change result: Crown v Dolphin");
    await click("Clear this result");
    await click("Clear Result");
    await waitFor(() => expect(season().playOffs![0]!.result).toBeNull());
  });

  it("is added across divisions, from Manage, and shown in both", async () => {
    await openHome();
    await manage("Add a play-off");
    await userEvent.clear(dialog().getByRole("textbox", { name: "Title" }));
    await userEvent.type(dialog().getByRole("textbox", { name: "Title" }), "Promotion");
    await choose("Home team", "Bell");
    await choose("Away team", "Fox");
    await userEvent.selectOptions(dialog().getByRole("combobox", { name: "Format" }), "Best of 15");
    await pick("Neutral venue");
    expect(dialog().getByRole("button", { name: "Add Play-Off" })).toBeDisabled();
    await userEvent.type(await dialog().findByRole("textbox", { name: "New venue's name" }), "Town Hall");
    await act("Add Play-Off");
    await waitFor(() => expect(playOffs().getByText("Thu 8 Oct · Best of 15 · Division 1 v Division 2")).toBeInTheDocument());
    await chooseTab("Division 2");
    await waitFor(() => expect(playOffs().getByText("Promotion")).toBeInTheDocument());
    expect(playOffs().getByText("Neutral venue: Town Hall")).toBeInTheDocument();
  });

  it("opens the division of its teams, if it has none from the one showing", async () => {
    await openHome();
    await manage("Add a play-off");
    await choose("Home team", "Eagle");
    await choose("Away team", "Fox");
    await pick("Home team's");
    await act("Add Play-Off");
    await waitFor(() => expect(playOffs().getByText("Eagle")).toBeInTheDocument());
    expect(screen.getByRole("tab", { name: "Division 2" })).toHaveAttribute("aria-selected", "true");
  });

  it("is changed, but not its teams once it has a result, and deleted", async () => {
    season().playOffs = [fakePlayOff("1/t1", "1/t2", { title: "Decider", result: { ...fakeResult(7, 2) } }), fakePlayOff("1/t3", "2/t1", { playOffId: "playoff2" })];
    await openHome(`${HOME}?tab=fixtures`);
    await click("Change Play-off: Crown v Eagle");
    await choose("Away team", "Fox");
    await act("Save");
    await waitFor(() => expect(playOffs().getByText("Fox")).toBeInTheDocument());

    await chooseTab("Results");
    await click("Change Decider: Anchor v Bell");
    expect(dialog().queryByRole("combobox")).not.toBeInTheDocument();
    await act("Delete this play-off");
    expect(dialog().getByText(/^Its result goes too/)).toBeInTheDocument();
    await act("Cancel");
    await act("Delete this play-off");
    await act("Delete Play-Off");
    await waitFor(() => expect(season().playOffs).toHaveLength(1));
    expect(screen.queryByRole("region", { name: "Play-offs" })).not.toBeInTheDocument();
  });

  it("can be tried again if the teams, or saving it, fail", async () => {
    await openHome();
    api.fail("GET", /divisions\/2$/, 500);
    await manage("Add a play-off");
    expect(await screen.findByText("The teams couldn't be loaded.")).toBeInTheDocument();
    await act("Try again");
    await choose("Home team", "Bell");
    await choose("Away team", "Fox");
    await pick("Home team's");
    api.fail("PUT", /play-offs/, 500);
    await act("Add Play-Off");
    await waitFor(() => expect(toasts.at(-1)).toMatchObject({ title: "Couldn't Add the Play-Off" }));
    await act("Add Play-Off");
    await waitFor(() => expect(season().playOffs).toHaveLength(1));
  });

  it("is only shown to anyone else, and once its season is reopened", async () => {
    season().playOffs = [fakePlayOff("1/t1", "1/t2")];
    asBob();
    await openHome(`${HOME}?tab=fixtures`);
    expect(playOffs().getByText("Anchor")).toBeInTheDocument();
    expect(playOffs().queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add a play-off" })).not.toBeInTheDocument();
  });

  it("can't be changed while its season is live again", async () => {
    season().playOffs = [fakePlayOff("1/t1", "1/t2")];
    season().status = "live";
    await openHome(`${HOME}?tab=fixtures`);
    expect(playOffs().queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add a play-off" })).not.toBeInTheDocument();
  });
});

describe("managing a league", () => {
  const ask = () => within(screen.getByRole("alertdialog"));
  const answer = (name: string) => userEvent.click(ask().getByRole("button", { name }));

  it("finishes a season early, saying what's unplayed, and reopens it", async () => {
    await openHome();
    await manage("Finish season");
    expect(await screen.findByText(/^3 matches without a result will stay unplayed/)).toBeInTheDocument();
    await answer("Finish Season");
    await waitFor(() => expect(season().status).toBe("complete"));
    expect(toasts.at(-1)).toEqual({ title: "Winter Has Finished" });
    await manage("Reopen season");
    await answer("Reopen Season");
    await waitFor(() => expect(season().status).toBe("live"));
  });

  it("suggests finishing once every division's matches are played", async () => {
    const [first, second] = season().divisions;
    first!.results = { ...first!.results, fixture3: fakeResult(7, 0), fixture4: fakeResult(7, 0) };
    await openHome();
    await waitFor(() => expect(api.requests.some(({ path }) => path.endsWith("/divisions/2"))).toBe(true));
    expect(screen.queryByText("Every match of Winter has been played.")).not.toBeInTheDocument();
    second!.results = { fixture1: fakeResult(7, 0) };
    await chooseTab(/Division\s2/);
    expect(await screen.findByText("Every match of Winter has been played.")).toBeInTheDocument();
    await click("Finish season");
    expect(await screen.findByText(/^Every match has been played/)).toBeInTheDocument();
    await answer("Cancel");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("goes back to draft only if no division has a result", async () => {
    const [first, second] = season().divisions;
    first!.results = {};
    second!.results = { fixture1: fakeResult(7, 0) };
    await openHome();
    await manage("Back to draft");
    expect(await screen.findByText("It has 1 match with a result. Clear them first.")).toBeInTheDocument();
    expect(ask().getByRole("button", { name: "Back to Draft" })).toBeDisabled();
    await answer("Cancel");
    second!.results = {};
    await manage("Back to draft");
    await waitFor(() => expect(ask().getByRole("button", { name: "Back to Draft" })).toBeEnabled());
    await answer("Back to Draft");
    expect(await screen.findByText("This season is a draft, so only the league's administrators can see it.")).toBeInTheDocument();
    // Nobody else could open the link now.
    expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
    await click("Edit fixtures");
    expect(await screen.findByRole("heading", { name: "Winter Fixtures" })).toBeInTheDocument();
    await click("Close");
    expect(await screen.findByRole("heading", { name: "Eastwick Darts" })).toBeInTheDocument();
  });

  it("changes a draft's name and start date, then deletes it", async () => {
    api.leagues = [fakeLeague({ seasons: [draftSeason(FIXTURES)] })];
    await openHome();
    await manage("Name and start date");
    const name = ask().getByRole("textbox", { name: "Name" });
    await userEvent.clear(name);
    expect(ask().getByText("Enter a name")).toBeInTheDocument();
    await userEvent.type(name, "Spring");
    fireEvent.change(ask().getByLabelText("Start date"), { target: { value: "" } });
    expect(ask().getByText("Choose a date")).toBeInTheDocument();
    fireEvent.change(ask().getByLabelText("Start date"), { target: { value: "2026-11-02" } });
    await answer("Save");
    await waitFor(() => expect(season()).toMatchObject({ name: "Spring", startDate: "2026-11-02" }));
    await manage("Delete draft");
    await answer("Delete Draft");
    expect(await screen.findByText(/^No seasons yet/)).toBeInTheDocument();
    await click("Create a season");
    await waitFor(() => expect(router.location).toBe(`/leagues/season/new?id=${LEAGUE_ID}`));
  });

  it("renames a season that's live, but not its start", async () => {
    await openHome();
    await manage("Rename season");
    expect(ask().queryByLabelText("Start date")).not.toBeInTheDocument();
    await userEvent.type(ask().getByRole("textbox", { name: "Name" }), " A");
    api.fail("PUT", /./, 500);
    await answer("Save");
    await waitFor(() => expect(toasts.at(-1)).toMatchObject({ title: "Couldn't Save the Season" }));
    await answer("Save");
    await waitFor(() => expect(season().name).toBe("Winter A"));
  });

  it("names the divisions, which are then called that throughout (D52)", async () => {
    await openHome();
    await manage("Division names");
    const [first, second] = [1, 2].map((number) => ask().getByRole("textbox", { name: `Division ${number}` }));
    expect(ask().getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.type(first!, "Gold");
    await userEvent.type(second!, "gold");
    expect(ask().getByText("Two divisions are called gold")).toBeInTheDocument();
    expect(ask().getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.clear(second!);
    await userEvent.type(second!, "Silver ");
    await answer("Save");
    await waitFor(() => expect(screen.getByRole("tab", { name: "Gold" })).toHaveAttribute("aria-selected", "true"));
    expect(toasts.at(-1)).toEqual({ title: "Division Names Saved" });
    expect(season()).toMatchObject({ name: "Winter", divisionNames: ["Gold", "Silver"] });
    await chooseTab("Silver");
    await waitFor(() => expect(screen.getByRole("tab", { name: "Silver" })).toHaveAttribute("aria-selected", "true"));
    await manage("Rename a team");
    expect(ask().getByText(/^Silver\. Its fixtures/)).toBeInTheDocument();
    await answer("Cancel");
    await manage("Remove a team");
    expect(ask().getByText(/^From Silver,/)).toBeInTheDocument();
    await answer("Cancel");

    // Back to its number.
    await manage("Division names");
    await userEvent.clear(ask().getByRole("textbox", { name: "Division 2" }));
    await answer("Save");
    await waitFor(() => expect(screen.getByRole("tab", { name: "Division 2" })).toBeInTheDocument());
  });

  it("doesn't name a division on its own", async () => {
    season().divisions.pop();
    await openHome();
    await click("Manage");
    expect(screen.getByRole("button", { name: "Rename season" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Division names" })).not.toBeInTheDocument();
  });

  it("renames a team", async () => {
    await openHome();
    await manage("Rename a team");
    await userEvent.selectOptions(ask().getByRole("combobox", { name: "Team" }), "Bell");
    const name = ask().getByRole("textbox", { name: "New name" });
    expect(name).toHaveValue("Bell");
    await userEvent.clear(name);
    await userEvent.type(name, "crown");
    expect(ask().getByText("crown is already in this division")).toBeInTheDocument();
    await userEvent.type(name, " B");
    await answer("Rename");
    await waitFor(() => expect(screen.getByRole("rowheader", { name: "crown B" })).toBeInTheDocument());
    // The league's version went up with it, and the next change is made from that.
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    await manage("Finish season");
    await waitFor(() => expect(ask().getByRole("button", { name: "Finish Season" })).toBeEnabled());
    await answer("Finish Season");
    await waitFor(() => expect(season().status).toBe("complete"));
  });

  it("changes the league's details, and moves to its new address", async () => {
    await openHome();
    await manage("League details");
    const details = within(screen.getByRole("dialog", { name: "League Details" }));
    const address = details.getByRole("textbox", { name: "Web address" });
    await userEvent.clear(address);
    await userEvent.type(address, "ewdl");
    expect(details.getByText("Links to dartsy.co.uk/leagues/eastwick will keep working.")).toBeInTheDocument();
    await userEvent.click(details.getByRole("switch", { name: "Anyone with the link can view" }));
    await waitFor(() => expect(details.getByRole("button", { name: "Save" })).toBeEnabled());
    await userEvent.click(details.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(router.location).toBe("/leagues/ewdl"));
    expect(api.leagues[0]).toMatchObject({ address: "ewdl", oldAddresses: ["eastwick"], isPublic: false });
  });

  it("can go back to an old address, but not have a seventh", async () => {
    api.leagues[0]!.oldAddresses = ["aa1", "aa2", "aa3", "aa4", "aa5"];
    await openHome();
    await manage("League details");
    const details = within(screen.getByRole("dialog"));
    const address = details.getByRole("textbox", { name: "Web address" });
    fireEvent.change(address, { target: { value: "aa6" } });
    expect(details.getByText(/^This league has had 5 other addresses/)).toBeInTheDocument();
    expect(details.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(address, { target: { value: "aa3" } });
    expect(details.getByRole("button", { name: "Save" })).toBeEnabled();
    await userEvent.click(details.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await manage("League details");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("deletes the league once its name is typed", async () => {
    await openHome();
    await manage("Delete league");
    expect(ask().getByRole("button", { name: "Delete League" })).toBeDisabled();
    await userEvent.type(ask().getByRole("textbox", { name: "League name" }), "eastwick darts");
    await answer("Delete League");
    await waitFor(() => expect(router.location).toBe("/leagues?list=mine"));
    expect(api.leagues).toEqual([]);
    expect(toasts.at(-1)).toEqual({ title: "Eastwick Darts Has Been Deleted" });
  });

  it("opens the fixtures, a new season and the administrators", async () => {
    await openHome();
    await manage("Dates and free weeks");
    expect(await screen.findByRole("heading", { name: "Winter Fixtures" })).toBeInTheDocument();
    await click("Close");
    await screen.findByRole("heading", { name: "Eastwick Darts" });
    await manage("Create a season");
    expect(await screen.findByRole("heading", { name: "New Season" })).toBeInTheDocument();
    await click("Cancel");
    await screen.findByRole("heading", { name: "Eastwick Darts" });
    await manage("Administrators");
    expect(await screen.findByRole("heading", { name: "Administrators" })).toBeInTheDocument();
  });
});
