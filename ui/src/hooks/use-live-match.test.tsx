import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POLL_MS, RETRY_MAX_MS, RETRY_MIN_MS, useLiveMatch } from "@/hooks/use-live-match";
import type { SubscribeOptions } from "@/lib/live-events";
import { api, fakeTournament, resetFakes } from "@/test/fakes";
import { type FakeTournament, saveVisits, startOnBoard } from "@/test/fake-tournaments";

/*
 * A watched match kept up to date (spec: tournament-live-viewing, D7, D8, D14): by its channel's events where there's
 * an Event API, here a fake subscription the test drives, and by reading it every POLL_MS where there isn't.
 */

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);

const ID = "00000000-0000-4000-8000-000000000001";
const HOSTS = { httpHost: "abc.appsync-api.eu-west-2.amazonaws.com", realtimeHost: "abc.appsync-realtime-api.eu-west-2.amazonaws.com" };
let cup: FakeTournament;
let subscription: SubscribeOptions | undefined;
let stops: number;

const subscribe = (options: SubscribeOptions) => {
  subscription = options;
  return () => stops++;
};

beforeEach(() => {
  resetFakes();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.spyOn(console, "error").mockImplementation(() => {});
  cup = fakeTournament({ scoring: { startingScore: 301, boardCount: 1, liveViewing: true } });
  api.tournaments = [cup];
  startOnBoard(cup, 1, 0, "top");
  subscription = undefined;
  stops = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const reads = () => api.requests.filter(({ path }) => path === `/tournaments/${ID}/matches/0/live`).length;
const attempt = () => Number(cup.played![0]!.matchId.split(":")[2]);
const visitEvent = (seq: number, top: number[], legsPlayed = 0) => ({
  type: "visit",
  attempt: attempt(),
  legsPlayed,
  seq,
  currentLeg: { starter: "top", visits: { top: top.map((score) => ({ score, dartsAtDouble: 0 })), bottom: [] } },
});
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function watchPushed(random = () => 0) {
  return renderHook(() => useLiveMatch(ID, "0", { hosts: HOSTS, subscribe, random }));
}

async function loaded(hook: ReturnType<typeof watchPushed>) {
  await waitFor(() => expect(hook.result.current.state.kind).toBe("ready"));
  const { state } = hook.result.current;
  if (state.kind !== "ready") throw new Error("not ready");
  return state.watched;
}

describe("useLiveMatch, with the Event API (D7, D8)", () => {
  it("reads the match and subscribes to its channel with the ID token, and reads it again each time it's subscribed", async () => {
    const hook = watchPushed();
    expect(await loaded(hook)).toMatchObject({ state: "live", board: 1, seq: 0, currentLeg: null });
    expect(subscription).toMatchObject({ hosts: HOSTS, channel: `/live/${ID}/0` });
    expect(await subscription!.idToken()).toBe("id-token");
    expect(reads()).toBe(1);

    await act(async () => subscription!.onOpen());
    await waitFor(() => expect(reads()).toBe(2));
    // No polling: the events say what's changed.
    await pass(POLL_MS * 3);
    expect(reads()).toBe(2);
  });

  it("shows each event without reading the match again", async () => {
    const hook = watchPushed();
    await loaded(hook);

    act(() => subscription!.onEvent(visitEvent(3, [60])));
    expect(await loaded(hook)).toMatchObject({ seq: 3, currentLeg: { visits: { top: [{ score: 60 }] } } });
    act(() => subscription!.onEvent({ type: "unheard-of" }));
    act(() => subscription!.onEvent(visitEvent(2, [99])));
    expect(await loaded(hook)).toMatchObject({ seq: 3 });
    expect(reads()).toBe(1);
  });

  it("reads the match again when an event shows one was missed", async () => {
    const hook = watchPushed();
    await loaded(hook);
    saveVisits(cup, 1, 0, { attempt: attempt(), legs: { top: 0, bottom: 0 }, seq: 9, starter: "top", visits: { top: [{ score: 26, dartsAtDouble: 0 }], bottom: [] } });

    act(() => subscription!.onEvent({ type: "started", attempt: attempt() + 1, legsPlayed: 0, seq: 0, matchState: cup.played![0] }));

    await waitFor(() => expect(reads()).toBe(2));
    await waitFor(async () => expect(await loaded(hook)).toMatchObject({ seq: 9 }));
  });

  it("applies the events that arrive while it's reading to what it reads", async () => {
    const release = api.hold("GET", /\/live$/);
    const hook = watchPushed();
    await waitFor(() => expect(subscription).toBeDefined());

    act(() => subscription!.onEvent(visitEvent(4, [45])));
    expect(hook.result.current.state).toEqual({ kind: "loading" });
    release();

    expect(await loaded(hook)).toMatchObject({ seq: 4, currentLeg: { visits: { top: [{ score: 45 }] } } });
  });

  it("shows only the latest read: one that finishes late is older", async () => {
    const hook = watchPushed();
    await loaded(hook);
    const release = api.hold("GET", /\/live$/);
    await act(async () => subscription!.onOpen());
    saveVisits(cup, 1, 0, { attempt: attempt(), legs: { top: 0, bottom: 0 }, seq: 5, starter: "top", visits: { top: [{ score: 81, dartsAtDouble: 0 }], bottom: [] } });
    await act(async () => subscription!.onOpen());
    await waitFor(async () => expect(await loaded(hook)).toMatchObject({ seq: 5 }));

    cup.currentLegs = {};
    release();
    await pass(10);
    expect(await loaded(hook)).toMatchObject({ seq: 5 });
  });

  it("says it's reconnecting while the connection is down", async () => {
    const hook = watchPushed();
    await loaded(hook);
    expect(hook.result.current.isReconnecting).toBe(false);

    act(() => subscription!.onLost());
    expect(hook.result.current.isReconnecting).toBe(true);
    await act(async () => subscription!.onOpen());
    expect(hook.result.current.isReconnecting).toBe(false);
  });

  it("tries a failed read again after a jittered wait", async () => {
    expect([RETRY_MIN_MS, RETRY_MAX_MS]).toEqual([500, 3000]);
    api.fail("GET", /\/live$/, 500, 2);
    const hook = watchPushed(() => 0.5);
    // Noticed up to 50 ms after it was made: each wait of 1750 ms is checked either side of that.
    await waitFor(() => expect(reads()).toBe(1));
    await pass(1650);
    expect(reads()).toBe(1);
    await pass(150);
    expect(reads()).toBe(2);
    await pass(1650);
    expect(reads()).toBe(2);
    await pass(150);
    expect(reads()).toBe(3);
    expect(await loaded(hook)).toMatchObject({ state: "live" });
    expect(console.error).toHaveBeenCalledWith("Couldn't load the match being watched", expect.any(Error));
  });

  it("says a match that can't be watched is not found, and stops", async () => {
    cup.scoring = { startingScore: 301, boardCount: 1 };
    const hook = watchPushed();
    await waitFor(() => expect(hook.result.current.state).toEqual({ kind: "notFound" }));
    act(() => subscription!.onEvent(visitEvent(3, [60])));
    expect(hook.result.current.state).toEqual({ kind: "notFound" });
  });

  it("lets go of the subscription, and of reads under way, when it's done with", async () => {
    const release = api.hold("GET", /\/live$/);
    const hook = watchPushed();
    await waitFor(() => expect(subscription).toBeDefined());
    hook.unmount();
    expect(stops).toBe(1);
    release();
    await pass(10);
    expect(hook.result.current.state).toEqual({ kind: "loading" });

    // Nor tries a failed one again.
    api.fail("GET", /\/live$/, 500);
    const other = watchPushed();
    await waitFor(() => expect(reads()).toBe(2));
    other.unmount();
    await pass(RETRY_MAX_MS);
    expect(reads()).toBe(2);
  });
});

describe("useLiveMatch, without the Event API (D14)", () => {
  const watchPolled = () => renderHook(() => useLiveMatch(ID, "0", { hosts: { httpHost: "", realtimeHost: "" }, subscribe }));

  it("reads the match every POLL_MS while the page is visible, and subscribes to nothing", async () => {
    expect(POLL_MS).toBe(2000);
    const hook = watchPolled();
    await loaded(hook);
    expect(subscription).toBeUndefined();

    await pass(POLL_MS);
    expect(reads()).toBe(2);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await pass(POLL_MS * 2);
    expect(reads()).toBe(2);
  });

  it("stops once the match is over", async () => {
    const hook = watchPolled();
    await loaded(hook);
    cup.results[0] = { top: 2, bottom: 0 };
    await pass(POLL_MS);
    expect(await loaded(hook)).toMatchObject({ state: "complete" });
    await pass(POLL_MS * 3);
    expect(reads()).toBe(2);
  });

  it("needs both hosts to subscribe", async () => {
    renderHook(() => useLiveMatch(ID, "0", { hosts: { ...HOSTS, realtimeHost: "" }, subscribe }));
    await pass(10);
    expect(subscription).toBeUndefined();
    renderHook(() => useLiveMatch(ID, "0", { hosts: { ...HOSTS, httpHost: "" }, subscribe }));
    await pass(10);
    expect(subscription).toBeUndefined();
  });
});

