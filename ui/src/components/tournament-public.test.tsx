import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SCORED_REFRESH_MS } from "@/hooks/use-tournament";
import { RETURN_TO_KEY } from "@/lib/return-to";
import { App } from "@/test/app";
import { groupResults, groupsTournament } from "@/test/fake-groups";
import { type FakeTournament, fakeTournament } from "@/test/fake-tournaments";
import { amplifyAuthModule, api, historyMatch, resetFakes, router, session, toasts } from "@/test/fakes";

/*
 * A tournament with groups for someone who isn't signed in, and the switch that decides whether they can see it (spec:
 * group-tournaments, D30, D31, D50). The fake sends exactly the fields tournament-service does.
 */

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule);

const ID = "00000000-0000-4000-8000-000000000001";
const PATH = `/tournament?id=${ID}`;
const MINE = { creatorSubject: "sub-alice", creatorName: "Alice" };
const TOP = { top: 2, bottom: 0 };

beforeEach(() => {
  resetFakes();
  sessionStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function show(tournament: FakeTournament, path = PATH) {
  api.tournaments = [tournament];
  router.reset(path);
  render(<App />);
}
const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const sheet = () => screen.getByRole("alertdialog");
const title = (name: string) => screen.findByRole("heading", { level: 1, name });

describe("without signing in", () => {
  beforeEach(() => {
    session.token = undefined;
  });

  it("has the tables, with a way to log in, no bar, and nothing about who runs it", async () => {
    show(groupsTournament());
    await title("Friday Groups");

    expect(screen.getByRole("table", { name: "Group 1" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("button", { name: /Back|Manage/ })).toBeNull();
    expect(screen.queryByText(/Run by/)).toBeNull();
    expect(screen.queryByText("Manage Tournament")).toBeNull();
    expect(api.requests.every(({ path }) => path.startsWith("/public/tournaments/"))).toBe(true);

    await click("Login");
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(PATH);
    expect(amplifyAuthModule.signInWithRedirect).toHaveBeenCalledTimes(1);
  });

  it("opens a group and goes back, and comes back to it after logging in", async () => {
    show(groupsTournament(), `${PATH}&group=2`);
    await title("Group 2");
    await click("Login");
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(`${PATH}&group=2`);
    await userEvent.click(screen.getAllByRole("button", { name: "Back to Groups" })[0]!);
    await userEvent.click(await screen.findByRole("tab", { name: "On now" }));
    expect(router.location).toBe(`${PATH}&tab=now`);
    expect(screen.getAllByText(/^Marker: /).length).toBeGreaterThan(0);
  });

  it("shows a live match's legs, and has them log in to watch it", async () => {
    show(groupsTournament({ schedule: { 3: { state: "live", board: 1, legs: { top: 1, bottom: 0 } } } }), `${PATH}&tab=now`);
    await title("Friday Groups");
    await click("Group 1: Bob 1, Cat 0. Live on Board 1. View match");
    expect(within(sheet()).getByText("1")).toBeInTheDocument();
    await userEvent.click(within(sheet()).getByRole("button", { name: "Log in to Watch Live" }));
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(`/tournament/watch?id=${ID}&match=3`);
    expect(amplifyAuthModule.signInWithRedirect).toHaveBeenCalledTimes(1);
  });

  it("has a finished match's stats, and the champion's", async () => {
    const run = [{ matchIndex: 2, round: "Final", opponent: "Eve", legs: { won: 2, lost: 0 }, hasStats: false }];
    const stats = { 3: historyMatch("m", "2026-12-11T20:00:00.000Z") };
    show(groupsTournament({ results: groupResults([TOP, TOP, TOP]), stats, championStats: { name: "Ann", legsWon: 2, legsLost: 0, run, stats: null } }));
    await title("Friday Groups");
    await click(/Ann wins!/);
    expect(await within(sheet()).findByText("v Eve")).toBeInTheDocument();
    await userEvent.click(within(sheet()).getByRole("button", { name: "Close" }));

    await userEvent.click(screen.getByRole("tab", { name: "Groups" }));
    await click("Group 1");
    await click(/^Group 1: Bob 2, Cat 0/);
    await userEvent.click(within(sheet()).getByRole("button", { name: "View Stats" }));
    expect((await screen.findAllByRole("button", { name: /^Back to Tournament/ }))[0]).toBeInTheDocument();
    expect(api.requests.map(({ path }) => path)).toEqual(expect.arrayContaining([`/public/tournaments/${ID}/champion`, `/public/tournaments/${ID}/matches/3/stats`]));
    expect(api.requests.every(({ path }) => path.startsWith("/public/"))).toBe(true);
  });

  it("works when the session can't be read", async () => {
    session.error = new Error("refresh failed");
    show(groupsTournament());
    await title("Friday Groups");
  });

  it.each([
    ["it's private", () => groupsTournament({ isPublic: false })],
    ["it hasn't been drawn", () => groupsTournament({ players: ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"] }, { groups: [] })],
    ["it's a knockout alone", () => fakeTournament()],
  ])("asks them to log in if %s", async (_, tournament) => {
    show(tournament());
    await title("A Dartsy Tournament");
    await click("Login");
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(PATH);
  });

  it("asks them to log in once it's made private", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const cup = groupsTournament();
    show(cup);
    await title("Friday Groups");
    cup.isPublic = false;
    await act(() => vi.advanceTimersByTimeAsync(SCORED_REFRESH_MS));
    await title("A Dartsy Tournament");
  });

  it("can be tried again if it couldn't be loaded", async () => {
    api.fail("GET", /^\/public/, 500);
    show(groupsTournament());
    await click((await screen.findByRole("button", { name: "Try again" })).textContent!);
    await title("Friday Groups");
  });

  it("comes back to a link to watch a match after logging in", async () => {
    const watch = `/tournament/watch?id=${ID}&match=3`;
    show(groupsTournament(), watch);
    await userEvent.click((await screen.findAllByRole("button", { name: "Login" })).at(-1)!);
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(watch);
  });
});

describe("who can view it, for whoever runs it (D30)", () => {
  const visibility = () => screen.getByRole("switch", { name: "Anyone with the link can view" });

  it("is anyone until it's turned off, and can be turned on again", async () => {
    const cup = groupsTournament(MINE);
    show(cup);
    await title("Friday Groups");
    expect(visibility()).toBeChecked();
    expect(visibility()).toHaveAccessibleDescription("Anyone can see this tournament, including players' names. Turn this off to show it only to signed-in Dartsy players.");

    await userEvent.click(visibility());
    await waitFor(() => expect(visibility()).not.toBeChecked());
    expect(visibility()).toHaveAccessibleDescription("Only signed-in Dartsy players can see this tournament.");
    expect(cup.isPublic).toBe(false);
    await userEvent.click(visibility());
    await waitFor(() => expect(visibility()).toBeChecked());
    expect(toasts).toEqual([]);
  });

  it("says it's from the draw on, before then", async () => {
    show(groupsTournament({ ...MINE, players: ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"] }, { groups: [] }));
    await title("Friday Groups");
    expect(visibility()).toHaveAccessibleDescription(/^Once the draw is made, anyone can see this tournament/);
  });

  it("says so if it couldn't be changed", async () => {
    show(groupsTournament(MINE));
    await title("Friday Groups");
    api.fail("PUT", /\/visibility$/, 500);
    await userEvent.click(visibility());
    await waitFor(() => expect(toasts.at(-1)).toMatchObject({ title: "Couldn't Change Who Can View" }));
    expect(visibility()).toBeChecked();
  });

  it("isn't a choice for a knockout alone, or for anyone else", async () => {
    show(fakeTournament(MINE));
    await title("Friday Knockout");
    expect(screen.queryByRole("switch", { name: /Anyone/ })).toBeNull();
  });

  it("isn't a choice for someone who only follows it", async () => {
    show(groupsTournament());
    await title("Friday Groups");
    expect(screen.queryByRole("switch", { name: /Anyone/ })).toBeNull();
  });

  it.each([
    [true, "Anyone can open it."],
    [false, "Anyone signed in to Dartsy can open it."],
  ])("is said when the link is copied: %s", async (isPublic, description) => {
    vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    show(groupsTournament({ isPublic }));
    await title("Friday Groups");
    await click("Share");
    await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ description })]));
  });
});
