import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SLOW_MS } from "@/components/tournament-match-stats";
import { REFRESH_MS } from "@/hooks/use-tournament";
import { RETURN_TO_KEY } from "@/lib/return-to";
import type { Champion } from "@/lib/tournament-boards";
import { App } from "@/test/app";
import { groupResults, groupsTournament } from "@/test/fake-groups";
import type { FakeTournament } from "@/test/fake-tournaments";
import { api, fakeTournament, historyMatch, resetFakes, router, session, toasts } from "@/test/fakes";

/*
 * The page of a tournament's winner (spec: tournament-board-scoring, D33, D34): opened from the tournament or its own link.
 * Ann has won Bob's tournament. Alice is signed in.
 */

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule);

const PATH = "/tournament?id=00000000-0000-4000-8000-000000000001";
const WINNER = `${PATH}&view=winner`;
const TOP = { top: 2, bottom: 0 };

const champion: Champion = {
  name: "Ann",
  legsWon: 4,
  legsLost: 1,
  run: [
    { matchIndex: 0, round: "Semi-finals", opponent: "Bob", legs: { won: 2, lost: 1 }, hasStats: true, totals: { score: 1242, darts: 39 } },
    { matchIndex: 2, round: "Final", opponent: "Cat", legs: null, hasStats: false },
  ],
  stats: {
    matchesCounted: 1,
    highestCheckout: 120,
    bestLeg: 13,
    oneHundredAndEightyCount: 1,
    oneHundredAndFortyCount: 2,
    oneHundredCount: 3,
    totalMatchScore: 1242,
    totalMatchDartsThrown: 39,
    firstNineScore: 800,
    firstNineDartsThrown: 27,
    dartsAtDouble: 4,
    doublesHit: 2,
  },
};

const finished = (championStats: Champion = champion, change: Partial<FakeTournament> = {}) =>
  fakeTournament({ results: [{ top: 2, bottom: 1 }, TOP, { walkover: "top" }], championStats, ...change });

beforeEach(() => {
  resetFakes();
  sessionStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function show(tournament: FakeTournament, path = WINNER) {
  api.tournaments = [tournament];
  router.reset(path);
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: path === WINNER ? "Tournament Winner" : /^Friday/ });
}
const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const back = (name: string) => userEvent.click(screen.getAllByRole("button", { name })[0]!);
const region = (name: string) => screen.findByRole("region", { name });
/** Each figure in a part of the page, by its label. */
const figures = async (name: string) =>
  within(await region(name)).getAllByRole("term").map((term) => [term.textContent, term.nextElementSibling?.textContent]);
/** How full each bar in a part of the page is. */
const bars = async (name: string) => [...(await region(name)).querySelectorAll<HTMLElement>("[style]")].map((bar) => bar.style.width);
const matches = async () => within(await region("Matches")).getAllByRole("listitem").map((item) => item.textContent);

describe("the winner's page", () => {
  it("has who won what, then their scoring, then their matches with the final first", async () => {
    await show(finished());

    const banner = await region("Ann");
    expect(within(banner).getByText("Winner of Friday Knockout")).toBeInTheDocument();
    expect(await within(banner).findByText("Matches won")).toBeInTheDocument();
    expect(await figures("Ann")).toEqual([["Matches won", "2 of 2"], ["Legs won", "4"], ["Legs lost", "1"]]);
    expect(await figures("Scoring")).toEqual([
      ["Three-dart average", "95.54"], ["First 9 average", "88.89"], ["Highest checkout", "120"], ["Best leg", "13 darts"],
    ]);
    expect(screen.getByText("From 1 of 2 matches")).toBeInTheDocument();
    expect(await figures("High scores")).toEqual([["180s", "1"], ["140+", "2"], ["100+", "3"]]);
    expect((await bars("High scores")).map(parseFloat)).toEqual([expect.closeTo(33.3, 1), expect.closeTo(66.7, 1), 100]);
    expect(await figures("Finishing")).toEqual([["Checkout %", "50.0% (2/4)"]]);
    expect(await bars("Finishing")).toEqual(["50%"]);
    // A match's average is there only if a board scored it, with no bar.
    expect(await matches()).toEqual(["Final v Cat W/O ", "Semi-finals v Bob 95.54 avg Won 2–1 21View stats"]);
    expect(await bars("Matches")).toEqual([]);
    const headings = screen.getAllByRole("heading").map((heading) => heading.textContent);
    expect(headings).toEqual(["Tournament Winner", "Ann", "Scoring", "High scores", "Finishing", "Matches"]);
  });

  it("opens from the tournament, and goes back to it", async () => {
    await show(finished(), PATH);
    await click(/Ann wins! View stats/);
    expect(router.location).toBe(WINNER);
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Tournament Winner");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);

    await back("Back to Tournament");

    expect(router.history).toEqual([PATH]);
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Friday Knockout");
  });

  it("goes back to the tournament when its link was the first page", async () => {
    await show(finished());
    await back("Back to Tournament");
    expect(router.history).toEqual([PATH]);
  });

  it("opens a match's stats, and comes back to the winner without loading it again", async () => {
    await show(finished(champion, { stats: { 0: historyMatch("m", "2026-12-18T20:00:00.000Z") } }));
    await matches();
    await click(/v Bob.*View stats/);
    expect(screen.queryByRole("heading", { name: "Tournament Winner" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Back to Tournament" })).toBeNull();
    await screen.findAllByRole("button", { name: "Back to Winner" });

    await back("Back to Winner");

    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Tournament Winner");
    expect(api.requests.filter(({ path }) => path.endsWith("/champion"))).toHaveLength(1);
  });

  const scored = () => finished(champion, { stats: { 0: historyMatch("m", "2026-12-18T20:00:00.000Z") } });

  it("leaves a match's stats with the browser's own Back, as a phone's gesture does", async () => {
    await show(scored(), PATH);
    await click(/Ann wins!/);
    await matches();
    await userEvent.dblClick(screen.getByRole("button", { name: /v Bob.*View stats/ }));
    await screen.findByRole("heading", { level: 1, name: /vs Bob$/ });
    expect(router.history).toEqual([PATH, WINNER, `${WINNER}&stats=0`]);

    act(() => router.back());
    expect(await screen.findByRole("heading", { level: 1, name: "Tournament Winner" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /vs Bob$/ })).toBeNull();
    act(() => router.back());
    expect(await screen.findByRole("heading", { level: 1, name: "Friday Knockout" })).toBeInTheDocument();
  });

  it("stays while a match's stats load, unless they're slow", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await show(scored());
    await matches();
    const release = api.hold("GET", /stats$/);
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole("button", { name: /v Bob.*View stats/ }));
    expect(router.location).toBe(`${WINNER}&stats=0`);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Tournament Winner");
    expect(screen.queryByRole("status")).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(SLOW_MS));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Match Stats");
    expect(screen.getByRole("status", { name: "Loading the match's stats" })).toBeInTheDocument();
    await act(async () => release());
    expect(await screen.findByRole("heading", { level: 1, name: /vs Bob$/ })).toBeInTheDocument();
  });

  it("is under a match's stats opened from their own link", async () => {
    api.tournaments = [scored()];
    router.reset(`${WINNER}&stats=0`);
    render(<App />);
    await screen.findByRole("heading", { level: 1, name: /vs Bob$/ });
    await back("Back to Winner");
    expect(router.history).toEqual([WINNER]);
    expect(await screen.findByRole("heading", { level: 1, name: "Tournament Winner" })).toBeInTheDocument();
  });

  it("has their matches alone when none was scored in Dartsy", async () => {
    await show(finished({ ...champion, run: champion.run.map((match) => ({ ...match, hasStats: false, totals: undefined })), stats: null }));

    expect(await matches()).toEqual(["Final v Cat W/O ", "Semi-finals v Bob Won 2–1 21"]);
    expect(screen.getByText("Scoring stats are only recorded for matches scored in Dartsy.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Scoring" })).toBeNull();
  });

  it("has empty bars, and a dash for each figure there's none of", async () => {
    const none = { highestCheckout: 0, bestLeg: 0, oneHundredAndEightyCount: 0, oneHundredAndFortyCount: 0, oneHundredCount: 0, dartsAtDouble: 0, doublesHit: 0 };
    await show(finished({ ...champion, stats: { ...champion.stats!, ...none } }));

    expect((await figures("Scoring")).slice(2)).toEqual([["Highest checkout", "-"], ["Best leg", "-"]]);
    expect(await bars("High scores")).toEqual(["0%", "0%", "0%"]);
    expect(await figures("Finishing")).toEqual([["Checkout %", "-"]]);
    expect(await bars("Finishing")).toEqual(["0%"]);
  });

  it("includes their group matches, with any they lost", async () => {
    const run = [
      { matchIndex: 4, round: "Group 1", opponent: "Bob", legs: null, hasStats: false, isLost: true as const },
      { matchIndex: 5, round: "Group 1", opponent: "Cat", legs: { won: 1, lost: 2 }, hasStats: false, isLost: true as const },
      { matchIndex: 2, round: "Final", opponent: "Eve", legs: { won: 2, lost: 0 }, hasStats: false },
    ];
    await show(groupsTournament({ results: groupResults([TOP, TOP, TOP]), championStats: { name: "Ann", legsWon: 3, legsLost: 2, run, stats: null } }));

    expect(await matches()).toEqual(["Final v Eve Won 2–0 20", "Group 1 v Cat Lost 1–2 12", "Group 1 v Bob Lost W/O "]);
    expect((await figures("Ann"))[0]).toEqual(["Matches won", "1 of 3"]);
  });

  it("can be tried again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    api.fail("GET", /champion$/, 500);
    await show(finished());

    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));

    expect(await region("Scoring")).toBeInTheDocument();
  });

  it.each([200, 500])("can be left while it's loading (then a %i)", async (status) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const release = api.hold("GET", /champion$/);
    await show(finished());
    if (status === 500) api.tournaments[0]!.championStats = undefined;
    expect(screen.getByRole("status", { name: "Loading the winner's stats" })).toBeInTheDocument();
    await back("Back to Tournament");

    await act(async () => release());

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Friday Knockout");
    expect(screen.queryByRole("region", { name: "Ann" })).toBeNull();
  });

  it("is the tournament's own page while there's no winner, including once the final is cleared", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await show(finished());
    await region("Scoring");

    api.tournaments = [finished(champion, { results: [{ top: 2, bottom: 1 }, TOP, null], version: 9 })];
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));

    expect(await screen.findByRole("heading", { level: 1, name: "Friday Knockout" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Tournament Winner" })).toBeNull();
    expect(screen.queryByText(/wins!/)).toBeNull();
  });
});

describe("the winner's link", () => {
  it.each([
    { isPublic: false, copied: "Anyone signed in to Dartsy can open it." },
    { isPublic: true, copied: "Anyone can open it." },
  ])("is shared, saying who can open it (public: $isPublic)", async ({ isPublic, copied }) => {
    const user = userEvent.setup();
    const results = groupResults([TOP, TOP, TOP]);
    await show(groupsTournament({ results, isPublic, championStats: { ...champion, stats: null } }));
    await user.click(screen.getByRole("button", { name: "Share" }));
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}${WINNER}`);
    expect(toasts).toContainEqual({ title: "Link Copied", description: copied });
  });

  it("opens without signing in if the tournament is public, with nothing asked for as a player", async () => {
    session.token = undefined;
    const run = [{ matchIndex: 2, round: "Final", opponent: "Eve", legs: { won: 2, lost: 0 }, hasStats: true, totals: { score: 1002, darts: 36 } }];
    await show(groupsTournament({ results: groupResults([TOP, TOP, TOP]), championStats: { ...champion, run } }));

    expect(await matches()).toEqual(["Final v Eve 83.50 avg Won 2–0 20View stats"]);
    expect(api.requests.every(({ path }) => path.startsWith("/public/"))).toBe(true);
    await click("Login");
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(WINNER);
  });

  it("asks anyone not signed in to log in if it's private, and comes back to it", async () => {
    session.token = undefined;
    api.tournaments = [finished()];
    router.reset(WINNER);
    render(<App />);
    await screen.findByRole("heading", { name: "A Dartsy Tournament" });
    await click("Login");
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(WINNER);
  });
});
