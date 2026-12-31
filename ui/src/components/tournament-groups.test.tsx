import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SCORED_REFRESH_MS } from "@/hooks/use-tournament";
import { RETURN_TO_KEY } from "@/lib/return-to";
import { App } from "@/test/app";
import { groupResults, groupsTournament } from "@/test/fake-groups";
import { type FakeTournament, fillBoards } from "@/test/fake-tournaments";
import { api, historyMatch, resetFakes, router, session, toasts } from "@/test/fakes";

/*
 * Following a tournament with groups before its knockout (spec: group-tournaments, D26-D29, D47-D50), and what those who
 * run it can do from there. Bob's, with 8 players: see groupsTournament for its matches. Alice is signed in.
 */

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule);

const PATH = "/tournament?id=00000000-0000-4000-8000-000000000001";
const MINE = { creatorSubject: "sub-alice", creatorName: "Alice" };
const TOP = { top: 2, bottom: 0 };
const live = (board: number) => ({ state: "live" as const, board, legs: { top: 1, bottom: 0 } });

beforeEach(() => {
  resetFakes();
  sessionStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function show(tournament: FakeTournament, path = PATH) {
  api.tournaments = [tournament];
  router.reset(path);
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: /Friday Groups|Group \d/ });
}

const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const tab = (name: string) => screen.getByRole("tab", { name });
const tabs = () => screen.getAllByRole("tab").map((shown) => shown.textContent);
const rows = (table: HTMLElement) => within(table).getAllByRole("row").slice(1).map((row) => [...row.children].map((cell) => cell.textContent));
const region = (name: string) => screen.getByRole("region", { name });
const board = (number: number) => screen.getByRole("listitem", { name: `Board ${number}` });
/** What's in a list or section, by its matches' names. */
const matches = (within_: HTMLElement) => [...within_.querySelectorAll("button[aria-label], [role=group][aria-label]")].map((card) => card.getAttribute("aria-label"));
const sheet = () => screen.getByRole("alertdialog");

describe("the Groups tab", () => {
  it("has every group's table, and marks the places that go through", async () => {
    await show(groupsTournament({ results: groupResults().with(3, { walkover: "bottom" }).with(14, null) }));

    expect(tabs()).toEqual(["Groups", "On now", "Knockout"]);
    expect(tab("Groups")).toHaveAttribute("aria-selected", "true");
    const table = screen.getByRole("table", { name: "Group 1" });
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.lastElementChild?.textContent ?? cell.textContent)).toEqual([
      "Position", "Player", "3-dart average", "Won", "Lost", "Leg difference", "Points",
    ]);
    expect(rows(table)).toEqual([
      ["1", "Ann, in a place that goes through", "–", "3", "0", "+6", "6"],
      ["2", "Cat, in a place that goes through", "–", "2", "1", "+2", "4"],
      ["3", "Bob", "–", "1", "2", "−2", "2"],
      ["4", "Dan", "–", "0", "3", "−6", "0"],
    ]);
    expect(screen.getByRole("table", { name: "Group 2" })).toBeInTheDocument();
    expect(screen.getByText(/The top 2 go through/)).toBeInTheDocument();
    expect(screen.getByText("Select a group to see its matches.")).toBeInTheDocument();
  });

  it("says who shares a place, their averages, and who has been removed", async () => {
    const totals = { 3: { top: [501, 20] as [number, number], bottom: [400, 20] as [number, number] } };
    await show(groupsTournament({ results: Array(15).fill(null).with(3, TOP) }, { totals, removed: [3], advancing: 1, groupCount: 4 }));

    expect(rows(screen.getByRole("table", { name: "Group 1" })).map(([place, name, average]) => [place, name, average])).toEqual([
      ["1", "Bob, in a place that goes through", "75.15"],
      ["2", "Ann", "–"],
      ["3", "Cat", "60.00"],
    ]);
    expect(rows(screen.getByRole("table", { name: "Group 2" }))[0]![0]).toBe("1=");
    expect(screen.getByText("Dan was removed. None of their matches count.")).toBeInTheDocument();
    expect(screen.getByText(/The top player goes through/)).toBeInTheDocument();
  });

  it("keeps its tab in the address, and up to date", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const cup = groupsTournament();
    await show(cup);

    cup.results[3] = TOP;
    fillBoards(cup);
    cup.version++;
    await act(() => vi.advanceTimersByTimeAsync(SCORED_REFRESH_MS));
    await waitFor(() => expect(rows(screen.getByRole("table", { name: "Group 1" }))[0]![1]).toMatch(/^Bob/));

    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(tab("On now"));
    expect(router.history).toEqual([`${PATH}&tab=now`]);
    expect(tab("On now")).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("a group's page", () => {
  it("opens from its heading, with its table, fixtures and results, and goes back", async () => {
    const results = Array(15).fill(null).with(3, TOP).with(4, { top: 2, bottom: 1 });
    await show(groupsTournament({ results, schedule: { 7: live(1), 5: { state: "held" } } }, { finished: [4, 3] }));

    await click("Group 1");

    expect(router.location).toBe(`${PATH}&group=1`);
    expect(screen.getByRole("heading", { level: 1, name: "Group 1" })).toHaveFocus();
    expect(screen.getByText("Friday Groups")).toBeInTheDocument();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["Table", "Fixtures", "Results"]);
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(matches(region("Fixtures"))).toEqual([
      "Group 1: Ann 1, Cat 0. Live on Board 1. Watch live",
      "Group 1: Ann against Bob. On hold",
      "Group 1: Cat against Dan",
      "Group 1: Bob against Dan",
    ]);
    expect(within(region("Fixtures")).getAllByText(/^Marker/).map((marker) => marker.textContent)).toEqual([
      expect.stringMatching(/^Marker: (Bob|Dan)$/), "Marker: Dan", "Marker: Bob", "Marker: Cat",
    ]);
    expect(matches(region("Results"))).toEqual(["Group 1: Bob 2, Cat 0", "Group 1: Ann 2, Dan 1"]);
    expect(within(region("Results")).queryByText(/Marker/)).toBeNull();

    await userEvent.click(screen.getAllByRole("button", { name: "Back to Groups" })[0]!);
    expect(router.location).toBe(PATH);
    expect(tab("Groups")).toHaveAttribute("aria-selected", "true");
  });

  it("starts at the top, and goes back to where the groups were", async () => {
    await show(groupsTournament());
    Object.defineProperty(window, "scrollY", { value: 640, configurable: true });
    await click("Group 2");
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
    await userEvent.click(screen.getAllByRole("button", { name: "Back to Groups" })[0]!);
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 640);
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  });

  it("can be opened from its link, has no empty sections, and goes back to the groups", async () => {
    await show(groupsTournament({ results: groupResults() }), `${PATH}&group=2`);

    expect(screen.getByRole("heading", { level: 1, name: "Group 2" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Fixtures" })).toBeNull();
    expect(within(region("Results")).getAllByRole("listitem")).toHaveLength(6);
    await userEvent.click(screen.getAllByRole("button", { name: "Back to Groups" })[1]!);
    expect(router.history).toEqual([`${PATH}&tab=groups`]);
    expect(tab("Groups")).toHaveAttribute("aria-selected", "true");
  });

  it("isn't shown for a group there isn't", async () => {
    await show(groupsTournament(), `${PATH}&group=3`);
    expect(screen.getByRole("heading", { level: 1, name: "Friday Groups" })).toBeInTheDocument();
  });

  it("keeps a match that's on another group's board, saying which", async () => {
    const results = Array(15).fill(null).fill(TOP, 9);
    await show(groupsTournament({ results, schedule: { 3: live(1), 4: live(2) } }), `${PATH}&group=1`);
    expect(matches(region("Fixtures")).slice(0, 2)).toEqual([
      "Group 1: Bob 1, Cat 0. Live on Board 1. Watch live",
      "Group 1: Ann 1, Dan 0. Live on Board 2. Watch live",
    ]);
    expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
  });

  it("opens a finished match's stats straight away for anyone who doesn't run it, and comes back", async () => {
    await show(groupsTournament({ results: groupResults(), stats: { 3: historyMatch("m", "2026-12-11T20:00:00.000Z") } }), `${PATH}&group=1`);
    await click("Group 1: Bob 2, Cat 0. View stats");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await userEvent.click((await screen.findAllByRole("button", { name: /^Back/ }))[0]!);
    expect(await screen.findByRole("heading", { level: 1, name: "Group 1" })).toBeInTheDocument();
    // One entered by hand has nothing to open.
    expect(screen.getByRole("group", { name: "Group 1: Ann 2, Dan 0" })).toBeInTheDocument();
  });

  it("is shared by its own link", async () => {
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await show(groupsTournament(), `${PATH}&group=2`);
    await click("Share");
    expect(writeText.mock.calls[0]![0]).toContain(`${PATH}&group=2`);
  });

  it("is come back to after logging in", async () => {
    session.token = undefined;
    api.tournaments = [groupsTournament()];
    router.reset(`${PATH}&group=2`);
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Login" }));
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(`${PATH}&group=2`);
  });
});

describe("On now", () => {
  it("has each board's match and marker, and the next", async () => {
    await show(groupsTournament({ schedule: { 3: live(1), 9: { state: "waiting", board: 2 } } }), `${PATH}&tab=now`);

    expect(matches(board(1))).toEqual(["Group 1: Bob 1, Cat 0. Live on Board 1. Watch live", "Group 1: Ann against Dan"]);
    expect(within(board(1)).getAllByText(/^Marker/).map((text) => text.textContent)).toEqual(["Marker: Ann", "Marker: Cat"]);
    expect(within(board(1)).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Now", "Next"]);
    expect(matches(board(2))).toEqual(["Group 2: Fay against Gus. Waiting on Board 2"]);
    expect(within(board(2)).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Next"]);
    expect(screen.queryByRole("region", { name: "Waiting for a board" })).toBeNull();

    await userEvent.click(within(board(1)).getByRole("button", { name: /Watch live/ }));
    expect(router.location).toBe("/tournament/watch?id=00000000-0000-4000-8000-000000000001&match=3");
  });

  it("says why a board has nothing, and which knockout matches wait for one", async () => {
    await show(groupsTournament({ results: groupResults().with(3, null) }), `${PATH}&tab=now`);
    expect(within(board(2)).getByText("Group 2 has finished.")).toBeInTheDocument();
  });

  it("lists the knockout's matches that wait for a board", async () => {
    const scoring = { startingScore: 501, boardCount: 1, liveViewing: true as const };
    await show(groupsTournament({ results: groupResults(), scoring }), `${PATH}&tab=now`);
    expect(matches(board(1))).toEqual(["Semi-finals: Ann against Fay. Waiting on Board 1"]);
    expect(matches(region("Waiting for a board"))).toEqual(["Semi-finals: Eve against Bob"]);
  });

  it("lists the matches on hold, for whoever runs it to put back", async () => {
    await show(groupsTournament({ ...MINE, schedule: { 5: { state: "held" } } }), `${PATH}&tab=now`);
    expect(matches(region("On hold"))).toEqual(["Group 1: Ann against Bob. On hold. View match"]);
    expect(within(region("On hold")).getByText("Select a match to put it back in the queue.")).toBeInTheDocument();

    await userEvent.click(within(region("On hold")).getByRole("button"));
    await userEvent.click(within(sheet()).getByRole("button", { name: "Put Back in the Queue" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "On hold" })).toBeNull());
  });

  it("lists the matches on hold for anyone, without saying they can be put back", async () => {
    await show(groupsTournament({ schedule: { 5: { state: "held" } } }), `${PATH}&tab=now`);
    expect(matches(region("On hold"))).toHaveLength(1);
    expect(screen.queryByText("Select a match to put it back in the queue.")).toBeNull();
  });

  it("goes once it's all over", async () => {
    await show(groupsTournament({ results: groupResults([TOP, TOP, TOP]) }), `${PATH}&tab=now`);
    expect(tabs()).toEqual(["Groups", "Knockout"]);
    expect(tab("Knockout")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Ann wins!")).toBeInTheDocument();
  });
});

describe("the Knockout tab", () => {
  it("says what it's waiting for, then has the bracket", async () => {
    const cup = groupsTournament();
    await show(cup, `${PATH}&tab=knockout`);
    expect(screen.getByText("The knockout draw will be shown once every group match has been played.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "The draw" })).toBeNull();
    expect(screen.queryByText(/^Select a match/)).toBeNull();
  });

  it("opens by itself once the groups have been played", async () => {
    await show(groupsTournament({ ...MINE, results: groupResults() }));
    expect(tab("Knockout")).toHaveAttribute("aria-selected", "true");
    expect(matches(screen.getByRole("group", { name: "The draw" }))).toEqual([
      "Semi-finals: Ann against Fay. Waiting on Board 1. View match",
      "Semi-finals: Eve against Bob. Waiting on Board 2. View match",
      "Final: to be decided against to be decided",
    ]);
    await click(/Ann against Fay/);
    expect(within(sheet()).getByText("Marker: Hal")).toBeInTheDocument();
  });

  it("says who's due to mark each match until it starts, for anyone", async () => {
    const markers = () => within(screen.getByRole("group", { name: "The draw" })).queryAllByText(/^Marker/).map((marker) => marker.textContent);
    const cup = groupsTournament({ results: groupResults() });
    await show(cup);
    expect(markers()).toEqual(["Marker: Hal", "Marker: Dan", "Marker: loser of the later semi-final"]);

    cup.schedule = { ...cup.schedule, 0: live(1) };
    cup.version++;
    act(() => window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(markers()).toEqual(["Marker: Dan", "Marker: loser of the later semi-final"]));
  });

  it("doesn't take the place of the groups while someone's reading them", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const cup = groupsTournament({ results: groupResults().with(14, null) });
    await show(cup);
    cup.results[14] = TOP;
    fillBoards(cup);
    cup.version++;
    await act(() => vi.advanceTimersByTimeAsync(SCORED_REFRESH_MS));
    expect(await screen.findByText("Select a group to see its matches.")).toBeInTheDocument();
    expect(tab("Groups")).toHaveAttribute("aria-selected", "true");
  });
});

describe("before the draw, and at the end", () => {
  it("says how it will be played, then opens on the groups", async () => {
    const players = ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"];
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const cup = groupsTournament({ players }, { groups: [] });
    await show(cup);
    expect(screen.getByText("2 groups: best of 3, top 2 through to the knockout")).toBeInTheDocument();
    expect(screen.queryByRole("tab")).toBeNull();

    const drawn = groupsTournament({ version: 2 });
    api.tournaments = [drawn];
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(await screen.findByRole("tab", { name: "Groups" })).toHaveAttribute("aria-selected", "true");
  });

  it("has the winner's group matches in their run, with one they lost", async () => {
    const run = [
      { matchIndex: 5, round: "Group 1", opponent: "Bob", legs: null, hasStats: false, isLost: true as const },
      { matchIndex: 2, round: "Final", opponent: "Eve", legs: { won: 2, lost: 0 }, hasStats: false },
    ];
    await show(groupsTournament({ results: groupResults([TOP, TOP, TOP]), championStats: { name: "Ann", legsWon: 2, legsLost: 0, run, stats: null } }));
    await click(/Ann wins!/);
    expect((await within(sheet()).findAllByRole("listitem")).map((item) => item.textContent)).toEqual(["Group 1v BobLost W/O", "Finalv Eve2–0"]);
  });
});

describe("for whoever runs it", () => {
  const openMatch = async (name: RegExp) => {
    await click(name);
    return sheet();
  };
  const actions = () => within(sheet()).getAllByRole("button").map((button) => button.textContent || button.getAttribute("aria-label"));
  const changes = () => api.requests.filter(({ method }) => method !== "GET").map(({ method, path }) => `${method} ${path}`);

  it("enters a result from the group's page, and moves a match to a board whose group has finished", async () => {
    await show(groupsTournament({ ...MINE, results: Array(15).fill(null).fill(TOP, 9), schedule: { 3: live(1) } }), `${PATH}&group=1`);

    await openMatch(/Ann against Dan/);
    expect(within(sheet()).getByRole("heading", { name: "Group 1" })).toBeInTheDocument();
    expect(within(sheet()).getByText("Marker: Cat")).toBeInTheDocument();
    await userEvent.click(within(sheet()).getByRole("button", { name: "Move to Another Board" }));
    await userEvent.click(within(sheet()).getByRole("button", { name: "Board 2" }));
    // Cat, who would mark it, is playing; and Ann, who was marking that match, now is too.
    expect(await within(region("Fixtures")).findAllByText("Marker needed")).toHaveLength(2);
    expect(screen.getByRole("button", { name: /Ann against Dan. Waiting on Board 2/ })).toBeInTheDocument();

    await openMatch(/Ann against Bob/);
    expect(actions()).toEqual(["Rename Ann", "Rename Bob", "Enter Result", "Change Marker", "Put on Hold", "Close"]);
    await userEvent.click(within(sheet()).getByRole("button", { name: "Enter Result" }));
    await userEvent.click(within(sheet()).getAllByRole("button", { name: /Walkover|walkover/ })[0]!);
    await userEvent.click(within(sheet()).getByRole("button", { name: /Save/ }));
    await waitFor(() => expect(region("Results")).toBeInTheDocument());
    expect(changes().slice(-2)).toEqual([
      "PUT /tournaments/00000000-0000-4000-8000-000000000001/matches/4/schedule",
      "PUT /tournaments/00000000-0000-4000-8000-000000000001/matches/5",
    ]);
    expect(toasts).toEqual([]);
  });

  it("moves a match ahead of the one waiting on its group's board", async () => {
    await show(groupsTournament(MINE), `${PATH}&group=1`);
    await openMatch(/Ann against Bob/);
    await userEvent.click(within(sheet()).getByRole("button", { name: "Move to Another Board" }));
    await userEvent.click(within(sheet()).getByRole("button", { name: /^Board 1.*Back to the queue: Bob v Cat$/ }));
    expect(await screen.findByRole("button", { name: /Ann against Bob. Waiting on Board 1/ })).toBeInTheDocument();
  });

  it("can't change a group's result once the knockout has started", async () => {
    await show(groupsTournament({ ...MINE, results: groupResults([TOP, null, null]) }), `${PATH}&group=1`);
    await openMatch(/Bob 2, Cat 0/);
    expect(within(sheet()).getByText("Group results can't be changed once the knockout has started.")).toBeInTheDocument();
    expect(actions()).toEqual(["Rename Bob", "Rename Cat", "Close"]);
    expect(within(sheet()).queryByText(/^Marker/)).toBeNull();
  });

  it("renames a player by their seat, everywhere", async () => {
    await show(groupsTournament(MINE), `${PATH}&group=2`);
    await openMatch(/Fay against Gus/);
    await userEvent.click(within(sheet()).getByRole("button", { name: "Rename Fay" }));
    const name = within(sheet()).getByRole("textbox");
    await userEvent.clear(name);
    await userEvent.type(name, "Faye");
    await userEvent.click(within(sheet()).getByRole("button", { name: /Save/ }));
    expect(await screen.findByRole("button", { name: /Faye against Gus/ })).toBeInTheDocument();
    expect(changes()).toEqual(["PUT /tournaments/00000000-0000-4000-8000-000000000001/players/5"]);
  });

  it("sees each board's group match, and can't change the number of boards until the groups have been played", async () => {
    await show(groupsTournament({ ...MINE, schedule: { 3: live(1), 9: { state: "waiting", board: 2 } } }));
    expect(within(board(1)).getByText("Playing: Bob v Cat")).toBeInTheDocument();
    expect(within(board(2)).getByText("Next: Fay v Gus")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "One board more" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "One board fewer" })).toBeDisabled();
    expect(screen.getByText("One for each group, until every group match has been played.")).toBeInTheDocument();
  });

  it("can change the number of boards for the knockout", async () => {
    await show(groupsTournament({ ...MINE, results: groupResults() }));
    await click("One board more");
    expect(await screen.findByRole("listitem", { name: "Board 3" })).toBeInTheDocument();
  });

  it("opens the stats of a match a board scored from its sheet, and comes back to the group", async () => {
    await show(groupsTournament({ ...MINE, results: Array(15).fill(null).with(3, TOP), stats: { 3: historyMatch("m", "2026-12-11T20:00:00.000Z") } }), `${PATH}&group=1`);
    await openMatch(/Bob 2, Cat 0/);
    await userEvent.click(within(sheet()).getByRole("button", { name: "View Stats" }));
    await userEvent.click((await screen.findAllByRole("button", { name: /^Back/ }))[0]!);
    expect(await screen.findByRole("heading", { level: 1, name: "Group 1" })).toBeInTheDocument();
  });
});

describe("nearest the bull, for whoever runs it (D35, D37)", () => {
  /** Ann, Bob and Cat beat each other in a circle. */
  const circle = (knockout?: FakeTournament["results"]) => groupResults(knockout).with(7, { top: 0, bottom: 2 });
  const prompt = () => screen.queryByRole("region", { name: "Nearest the bull in Group 1" });
  const choice = (name: string) => within(sheet()).getByRole("button", { name: new RegExp(`${name}$`) });
  const places = () => ["Ann", "Bob", "Cat"].map((name) => choice(name).textContent);
  const save = () => within(sheet()).getByRole("button", { name: "Save" });

  it("is asked for on the tournament's page, and brings on the knockout", async () => {
    await show(groupsTournament({ ...MINE, results: circle() }));
    expect(tab("Knockout")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Waiting for nearest the bull in Group 1.")).toBeInTheDocument();
    expect(prompt()).toHaveTextContent("Nearest the bull needed in Group 1: Ann, Bob and Cat. The knockout can't be drawn until it's decided.");

    await click("Record Nearest the Bull");
    expect(within(sheet()).getByText("Group 1. Select the players in order, nearest first.")).toBeInTheDocument();
    expect(places()).toEqual(["–Ann", "–Bob", "–Cat"]);
    expect(save()).toBeDisabled();
    await userEvent.click(choice("Bob"));
    expect(places()).toEqual(["–Ann", "1Bob", "–Cat"]);
    expect(save()).toBeDisabled();
    // The last falls into place, and choosing again takes someone out.
    await userEvent.click(choice("Cat"));
    expect(places()).toEqual(["3Ann", "1Bob", "2Cat"]);
    await userEvent.click(choice("Bob"));
    expect(places()).toEqual(["–Ann", "–Bob", "1Cat"]);
    await userEvent.click(choice("Ann"));
    expect(places()).toEqual(["2Ann", "3Bob", "1Cat"]);
    await userEvent.click(save());

    expect(await screen.findByRole("button", { name: /^Semi-finals: Cat against Fay/ })).toBeInTheDocument();
    expect(prompt()).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("can be recorded on the group's page, and changed until the knockout starts", async () => {
    const cup = groupsTournament({ ...MINE, results: circle() });
    await show(cup, `${PATH}&group=1`);
    await click("Record Nearest the Bull");
    await userEvent.click(choice("Cat"));
    await userEvent.click(choice("Bob"));
    await userEvent.click(save());
    expect(await screen.findByText("Decided by nearest the bull: Cat, Bob and Ann.")).toBeInTheDocument();

    await click("Change Nearest the Bull: Cat, Bob and Ann");
    await userEvent.click(choice("Ann"));
    await userEvent.click(choice("Bob"));
    await userEvent.click(save());
    expect(await screen.findByText("Decided by nearest the bull: Ann, Bob and Cat.")).toBeInTheDocument();
    expect(cup.groupStage!.bulls).toEqual([[0, 1, 2]]);
  });

  it("takes one choice between two", async () => {
    // Ann has the best average of the three, and Bob and Cat's are the same.
    const thrown = (darts: number) => ({ top: [501, darts] as [number, number], bottom: [300, 20] as [number, number] });
    const cup = groupsTournament({ ...MINE, results: circle() }, { totals: { 4: thrown(15), 6: thrown(20), 8: thrown(20) } });
    await show(cup, `${PATH}&group=1`);
    await click("Record Nearest the Bull");
    expect(within(sheet()).getByText("Group 1. Select who was nearest.")).toBeInTheDocument();
    await userEvent.click(choice("Cat"));
    expect(["Bob", "Cat"].map((name) => choice(name).textContent)).toEqual(["2Bob", "1Cat"]);
    await userEvent.click(save());
    expect(await screen.findByText("Decided by nearest the bull: Cat and Bob.")).toBeInTheDocument();
    expect(cup.groupStage!.bulls).toEqual([[2, 1]]);
  });

  it("goes when another administrator has recorded it, or it isn't needed any more", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const cup = groupsTournament({ ...MINE, results: circle() });
    await show(cup, `${PATH}&group=1`);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByRole("button", { name: "Record Nearest the Bull" }));
    cup.results[7] = TOP;
    fillBoards(cup);
    cup.version++;
    await act(() => vi.advanceTimersByTimeAsync(SCORED_REFRESH_MS));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(prompt()).toBeNull();
  });

  it("isn't offered to anyone else", async () => {
    await show(groupsTournament({ results: circle() }), `${PATH}&group=1`);
    expect(prompt()).toBeNull();
    expect(screen.queryByRole("region", { name: "Manage Group" })).toBeNull();
    expect(screen.getByText("Nearest the bull needed: Ann, Bob and Cat.")).toBeInTheDocument();
  });

  it("isn't offered once the knockout has started", async () => {
    await show(groupsTournament({ ...MINE, results: circle([TOP, null, null]) }, { bulls: [[2, 0, 1]] }), `${PATH}&group=1`);
    expect(screen.getByText("Decided by nearest the bull: Cat, Ann and Bob.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Manage Group" })).toBeNull();
  });

  it("stays open if it couldn't be saved", async () => {
    await show(groupsTournament({ ...MINE, results: circle() }));
    await click("Record Nearest the Bull");
    await userEvent.click(choice("Cat"));
    await userEvent.click(choice("Bob"));
    api.fail("PUT", /\/bull$/, 500);
    await userEvent.click(save());
    await waitFor(() => expect(toasts.at(-1)).toMatchObject({ title: "Couldn't Save Nearest the Bull" }));
    expect(places()).toEqual(["3Ann", "2Bob", "1Cat"]);
    await userEvent.click(within(sheet()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await click("Record Nearest the Bull");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("removing a player, for whoever runs it (D15)", () => {
  const inSheet = (name: string | RegExp) => within(sheet()).getByRole("button", { name });

  it("takes them out of the table and every match, once it's confirmed", async () => {
    await show(groupsTournament({ ...MINE, schedule: { 3: live(1) } }), `${PATH}&group=1`);
    await click("Remove a Player");
    expect(inSheet(/^Bob\s*Playing now$/)).toBeDisabled();
    expect(within(sheet()).getByText("To remove someone who's playing, abandon their match first.")).toBeInTheDocument();

    await userEvent.click(inSheet("Dan"));
    expect(within(sheet()).getByRole("heading", { name: "Remove Dan?" })).toBeInTheDocument();
    await userEvent.click(inSheet("Back"));
    await userEvent.click(inSheet("Cancel"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await click("Remove a Player");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await click("Remove a Player");
    await userEvent.click(inSheet("Dan"));
    expect(within(sheet()).getByText(/^None of their matches will count, played or not/)).toBeInTheDocument();
    await userEvent.click(inSheet("Remove Player"));

    expect(await screen.findByText("Dan was removed. None of their matches count.")).toBeInTheDocument();
    expect(rows(screen.getByRole("table")).map((row) => row[1])).toHaveLength(3);
    expect(within(region("Fixtures")).queryByRole("button", { name: /Dan/ })).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("isn't offered when too few would be left", async () => {
    await show(groupsTournament(MINE, { removed: [0, 1] }), `${PATH}&group=1`);
    expect(screen.queryByRole("button", { name: "Remove a Player" })).toBeNull();
  });

  it("closes if the player can't be removed any more", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const cup = groupsTournament(MINE);
    await show(cup, `${PATH}&group=1`);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByRole("button", { name: "Remove a Player" }));
    cup.groupStage!.removed = [0, 1];
    fillBoards(cup);
    cup.version++;
    await act(() => vi.advanceTimersByTimeAsync(SCORED_REFRESH_MS));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });
});

describe("choosing a marker, for whoever runs it (D42, D45)", () => {
  const inSheet = (name: string | RegExp) => within(sheet()).getByRole("button", { name });
  const offered = () => within(sheet()).getAllByRole("button").map((button) => button.textContent);

  it("offers a volunteer, or anyone who isn't playing or marking, and shows who was chosen", async () => {
    await show(groupsTournament({ ...MINE, schedule: { 3: live(1) } }), `${PATH}&group=1`);
    await click(/Bob 1, Cat 0/);
    expect(within(sheet()).getByText("Marker: Ann")).toBeInTheDocument();
    await userEvent.click(inSheet("Change Marker"));
    expect(offered()).toEqual(["Volunteer", "Dan", "Hal", "Cancel"]);

    await userEvent.click(inSheet("Hal"));
    expect(await within(sheet()).findByText("Marker: Hal")).toBeInTheDocument();
    await userEvent.click(inSheet("Change Marker"));
    await userEvent.click(inSheet("Volunteer"));
    expect(await within(sheet()).findByText("Marker: a volunteer")).toBeInTheDocument();
    await userEvent.click(inSheet("Change Marker"));
    expect(offered()).not.toContain("Volunteer");
    await userEvent.click(inSheet("Cancel"));
    expect(inSheet("Change Marker")).toBeInTheDocument();
  });

  it("asks for one when it's needed", async () => {
    const results = Array(15).fill(null).fill(TOP, 9);
    await show(groupsTournament({ ...MINE, results, schedule: { 3: live(1), 4: live(2) } }), `${PATH}&group=1`);
    await click(/Ann 1, Dan 0/);
    expect(within(sheet()).getByText("Marker needed")).toBeInTheDocument();
    await userEvent.click(inSheet("Choose a Marker"));
    expect(offered()).toEqual(["Volunteer", "Eve", "Fay", "Gus", "Hal", "Cancel"]);
    await userEvent.click(inSheet("Gus"));
    expect(await within(sheet()).findByText("Marker: Gus")).toBeInTheDocument();
  });

  it("isn't offered once the match has been played", async () => {
    await show(groupsTournament({ ...MINE, results: Array(15).fill(null).with(3, TOP) }), `${PATH}&group=1`);
    await click(/Bob 2, Cat 0/);
    expect(within(sheet()).queryByRole("button", { name: /Marker/ })).toBeNull();
  });

  it("isn't offered to someone following", async () => {
    await show(groupsTournament(), `${PATH}&group=1`);
    expect(screen.getByRole("group", { name: "Group 1: Ann against Bob" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Ann against Bob|Marker/ })).toBeNull();
  });
});
