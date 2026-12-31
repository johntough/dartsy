import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POLL_MS } from "@/hooks/use-live-match";
import { toBoard, toScorer } from "@/lib/board-device";
import type { MatchData } from "@/lib/types";
import { applyVisit } from "@/lib/visit";
import { App } from "@/test/app";
import { api, fakeTournament, resetFakes, router } from "@/test/fakes";
import { type FakeTournament, moveInSchedule, saveOnBoard, saveVisits, startOnBoard } from "@/test/fake-tournaments";
import { groupResults, groupsTournament } from "@/test/fake-groups";
import type { SubscribeOptions } from "@/lib/live-events";

/*
 * Watching a match of a tournament with live viewing (spec: tournament-live-viewing, R3–R8, D13, D15), as anyone
 * signed in does: from the bracket, read-only, as its board scores it. There's no Event API here, so the screen reads
 * the match every POLL_MS (D14); use-live-match.test.tsx covers its events.
 */

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule);

// The Event API's hosts, empty (so the screen polls) unless a test sets them; and the subscription a test then drives.
const live = vi.hoisted(() => ({ hosts: { httpHost: "", realtimeHost: "" }, subscription: undefined as SubscribeOptions | undefined }));
vi.mock("@/lib/config", async (actual) => ({ ...(await actual<typeof import("@/lib/config")>()), LIVE_EVENTS: live.hosts }));
vi.mock("@/lib/live-events", async (actual) => ({
  ...(await actual<typeof import("@/lib/live-events")>()),
  subscribeLive: (options: SubscribeOptions) => {
    live.subscription = options;
    return () => {};
  },
}));

const ID = "00000000-0000-4000-8000-000000000001";
const WATCH = `/tournament/watch?id=${ID}&match=0`;
let cup: FakeTournament;

beforeEach(() => {
  resetFakes();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  // Run by Bob, watched by Alice: Ann v Bob on board 1, from 301, best of 3.
  cup = fakeTournament({ scoring: { startingScore: 301, boardCount: 1, liveViewing: true } });
  api.tournaments = [cup];
});

afterEach(() => {
  vi.useRealTimers();
  Object.assign(live.hosts, { httpHost: "", realtimeHost: "" });
  live.subscription = undefined;
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const played = () => toScorer(cup.played![0]!);

/** Board 1 sends the leg under way, as its device does after each visit (D5). */
function sendVisits(seq: number, top: number[], bottom: number[]) {
  const match = cup.played![0]!;
  const visits = (scores: number[]) => scores.map((score) => ({ score, dartsAtDouble: 0 }));
  const legs = { top: match.initiatorUserMatchState.legsWon, bottom: match.challengedUserMatchState.legsWon };
  const starter = match.currentLegStarterPlayerSubject as "top" | "bottom";
  expect(saveVisits(cup, 1, 0, { attempt: Number(match.matchId.split(":")[2]), legs, seq, starter, visits: { top: visits(top), bottom: visits(bottom) } })).toBe(true);
}

/** Board 1 saves the leg Ann (top) wins: 180, 121, from 301, with Bob's 60 in between. */
function annWinsLeg(): MatchData {
  let match = played();
  const turn = () => (match.currentTurnPlayerSubject === "user1_subject" ? "player1" : "player2");
  if (turn() === "player2") match = applyVisit(match, "player2", { kind: "score", score: 60, dartsAtDouble: 0 });
  match = applyVisit(match, "player1", { kind: "score", score: 180, dartsAtDouble: 0 });
  match = applyVisit(match, "player2", { kind: "score", score: 60, dartsAtDouble: 0 });
  match = applyVisit(match, "player1", { kind: "checkout", score: 121, darts: 3, dartsAtDouble: 1 });
  if (match.initiatorUserMatchState.legsWon === 2) match = { ...match, matchStatus: "COMPLETED" };
  expect(saveOnBoard(cup, 1, 0, toBoard(match))).toBe(true);
  return match;
}

function watch() {
  router.reset(WATCH);
  render(<App />);
}

describe("watching a match (tournament-live-viewing)", () => {
  it("is opened from the bracket by anyone signed in, by selecting a live match", async () => {
    startOnBoard(cup, 1, 0, "top");
    router.reset(`/tournament?id=${ID}`);
    render(<App />);

    await user().click(await screen.findByRole("button", { name: /Ann .* Bob .* on Board 1\. Watch live$/ }));

    expect(router.location).toBe(WATCH);
    expect(await screen.findByText("Board 1 · Semi-finals")).toBeInTheDocument();
  });

  it("shows the scoring screen read-only: no keypad, entered score or menu, and a history that can't be tapped", async () => {
    startOnBoard(cup, 1, 0, "top");
    sendVisits(1, [60], [45]);
    watch();

    const scores = await screen.findByRole("region", { name: "Scores" });
    expect(within(scores).getByText("241")).toBeInTheDocument();
    expect(within(scores).getByText("256")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Score entry" })).not.toBeInTheDocument();
    for (const name of ["Enter score", "Delete", "1", "Match menu"]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    expect(within(scores).queryAllByRole("button")).toEqual([]);
    // The bar: ‹ Bracket, the board and round, and dark mode, as on a board device (R6).
    expect(screen.getByRole("button", { name: "Bracket" })).toBeInTheDocument();
    expect(screen.getByText("Board 1 · Semi-finals")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Dark mode" })).toBeInTheDocument();
  });

  it("follows each visit, a correction, and each leg as it's scored", async () => {
    startOnBoard(cup, 1, 0, "top");
    watch();
    await screen.findByRole("region", { name: "Scores" });
    expect(screen.getAllByText("301")).toHaveLength(2);

    sendVisits(1, [100], []);
    await pass(POLL_MS);
    expect(screen.getByText("201")).toBeInTheDocument();

    // Corrected on the board: 100 was 140.
    sendVisits(2, [140], []);
    await pass(POLL_MS);
    expect(screen.getByText("161")).toBeInTheDocument();
    expect(screen.queryByText("201")).not.toBeInTheDocument();

    annWinsLeg();
    await pass(POLL_MS);
    expect(screen.getAllByText("301")).toHaveLength(2);
    expect(screen.getByLabelText("Ann legs won: 1")).toBeInTheDocument();
  });

  it("shows the winner, then the stats, and goes back to the bracket", async () => {
    startOnBoard(cup, 1, 0, "top");
    watch();
    await screen.findByRole("region", { name: "Scores" });

    annWinsLeg();
    annWinsLeg();
    await pass(POLL_MS);

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Ann");
    expect(dialog).toHaveTextContent("The result is in the bracket.");
    await user().click(within(dialog).getByRole("button", { name: "View Match Stats" }));

    await user().click(await screen.findByRole("button", { name: "Back to Bracket" }));
    expect(router.location).toBe(`/tournament?id=${ID}`);
    // It's over: nothing more to read.
    const reads = api.requests.filter(({ path }) => path.endsWith("/live")).length;
    await pass(POLL_MS * 3);
    expect(api.requests.filter(({ path }) => path.endsWith("/live"))).toHaveLength(reads);
  });

  it("says when a match hasn't started yet, and starts by itself", async () => {
    watch();
    expect(await screen.findByRole("heading", { name: "This match hasn't started yet" })).toBeInTheDocument();
    expect(screen.getByText("Ann v Bob. It'll start here by itself.")).toBeInTheDocument();
    expect(screen.getByText("Board 1 · Semi-finals")).toBeInTheDocument();

    startOnBoard(cup, 1, 0, "top");
    await pass(POLL_MS);
    expect(await screen.findByRole("region", { name: "Scores" })).toBeInTheDocument();
  });

  it("says when the players of a match aren't known yet", async () => {
    router.reset(`/tournament/watch?id=${ID}&match=2`);
    render(<App />);
    expect(await screen.findByText("Its players aren't known yet.")).toBeInTheDocument();
  });

  it("says a match over without stats is over, and one that can't be watched can't", async () => {
    cup.results[0] = { top: 2, bottom: 0 };
    watch();
    expect(await screen.findByRole("heading", { name: "This match is over" })).toBeInTheDocument();

    cup.scoring = { startingScore: 301, boardCount: 1 };
    router.reset(WATCH);
    render(<App />);
    expect(await screen.findByRole("heading", { name: "This match can't be watched" })).toBeInTheDocument();
  });

  it("goes back to the bracket from ‹ Bracket", async () => {
    watch();
    await screen.findByRole("heading", { name: "This match hasn't started yet" });
    await user().click(screen.getByRole("button", { name: "Bracket" }));
    expect(router.location).toBe(`/tournament?id=${ID}`);
  });
});

describe("the bracket of a tournament with live viewing (D15)", () => {
  it("opens a live match's sheet for its organiser, with the way to watch it", async () => {
    startOnBoard(cup, 1, 0, "top");
    cup.creatorSubject = "sub-alice";
    router.reset(`/tournament?id=${ID}`);
    render(<App />);

    await user().click(await screen.findByRole("button", { name: /Ann .* on Board 1\. View match$/ }));
    expect(screen.getByRole("button", { name: /Abandon Match/ })).toBeInTheDocument();
    await user().click(screen.getByRole("button", { name: /Watch Live/ }));

    expect(router.location).toBe(WATCH);
  });

  it("opens other matches as it always has, and offers no watching without live viewing", async () => {
    cup.scoring = { startingScore: 301, boardCount: 1 };
    startOnBoard(cup, 1, 0, "top");
    cup.creatorSubject = "sub-alice";
    router.reset(`/tournament?id=${ID}`);
    render(<App />);

    await user().click(await screen.findByRole("button", { name: /Ann .* on Board 1\. View match$/ }));
    expect(screen.queryByRole("button", { name: /Watch Live/ })).not.toBeInTheDocument();
  });
});

describe("watching a match by the Event API's events (D7, D13)", () => {
  beforeEach(() => {
    Object.assign(live.hosts, { httpHost: "abc.appsync-api.eu-west-2.amazonaws.com", realtimeHost: "abc.appsync-realtime-api.eu-west-2.amazonaws.com" });
  });

  const attempt = () => Number(cup.played![0]!.matchId.split(":")[2]);

  it("says the organiser stopped the match, and shows it again if it's started afresh", async () => {
    startOnBoard(cup, 1, 0, "top");
    watch();
    await screen.findByRole("region", { name: "Scores" });
    expect(live.subscription?.channel).toBe(`/live/${ID}/0`);

    // The organiser abandons it: back to waiting on its board.
    const stopped = attempt();
    moveInSchedule(cup, 0, { board: 1 });
    delete cup.played![0];
    act(() => live.subscription!.onEvent({ type: "stopped", attempt: stopped }));

    expect(await screen.findByRole("heading", { name: "The organiser stopped this match" })).toBeInTheDocument();
    expect(screen.getByText("If it's started again, it'll show here.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Scores" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bracket" })).toBeInTheDocument();

    // Started again on the board: a newer attempt, read afresh.
    startOnBoard(cup, 1, 0, "top");
    expect(attempt()).toBeGreaterThan(stopped);
    act(() => live.subscription!.onEvent({ type: "started", attempt: attempt(), legsPlayed: 0, seq: 0, matchState: cup.played![0] }));
    expect(await screen.findByRole("region", { name: "Scores" })).toBeInTheDocument();
  });

  it("says it's reconnecting in the bar while the connection is down, and catches up once it's back", async () => {
    startOnBoard(cup, 1, 0, "top");
    watch();
    await screen.findByRole("region", { name: "Scores" });
    expect(screen.queryByText(/Reconnecting/)).not.toBeInTheDocument();

    act(() => live.subscription!.onLost());
    expect(screen.getByText("· Reconnecting…", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("Board 1 · Semi-finals", { exact: false })).toBeInTheDocument();

    // Visits scored while it was down are read once it's back.
    sendVisits(1, [100], []);
    await act(async () => live.subscription!.onOpen());
    expect(await screen.findByText("201")).toBeInTheDocument();
    expect(screen.queryByText(/Reconnecting/)).not.toBeInTheDocument();
  });
});

describe("a group's match (group-tournaments, D50)", () => {
  it("goes back to its group's page, where its result is", async () => {
    cup = groupsTournament({ scoring: { startingScore: 301, boardCount: 2, liveViewing: true }, results: groupResults() });
    api.tournaments = [cup];
    router.reset(`/tournament/watch?id=${ID}&match=9`);
    render(<App />);

    expect(await screen.findByText("Its result is in the table.")).toBeInTheDocument();
    await user().click(screen.getByRole("button", { name: "Group 2" }));
    expect(router.history).toEqual([`/tournament?id=${ID}&group=2`]);
  });
});
