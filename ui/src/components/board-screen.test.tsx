import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BoardScreen from "@/components/board-screen";
import { BOARD_MATCH_KEY, BOARD_TOKEN_KEY } from "@/lib/board-device";
import { api, fakeTournament, resetFakes, toasts, undrawnTournament } from "@/test/fakes";
import { groupsTournament } from "@/test/fake-groups";
import { type FakeTournament, fillBoards, moveInSchedule } from "@/test/fake-tournaments";

/*
 * Board mode on a device, as whoever is at the board uses it: pairing it, and scoring its matches. Nothing of sign-in
 * is faked here, so needing it would fail.
 */

vi.mock("@/lib/config", async () => ({ MATCH_ENGINE_URL: (await import("@/test/fakes")).MATCH_ENGINE_URL }));
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);

let cup: FakeTournament;

/** A scored tournament of one-leg matches from 301, at first on one board: Ann v Bob, then Cat v Dan. */
const scored = (change: Partial<FakeTournament> = {}) =>
  fakeTournament({ scoring: { startingScore: 301, boardCount: 1 }, format: { kind: "fixed", bestOf: 1 }, ...change });

beforeEach(() => {
  resetFakes();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => api.fetch(input, init));
  window.history.replaceState(null, "", "/board");
  cup = scored();
  api.tournaments = [cup];
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const tap = (name: string | RegExp) => user().click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.findByRole("heading", { name });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Opens the link in a board's QR code. */
function scan(board = 1) {
  window.history.replaceState(null, "", `/board#pair=${api.offerPairing(cup, board)}`);
  return render(<BoardScreen />);
}

async function start(firstThrower: string) {
  await tap("Start Match");
  await tap(firstThrower);
  await screen.findByRole("button", { name: "Enter score" });
}

async function enter(...scores: number[]) {
  for (const score of scores) {
    for (const digit of String(score)) await tap(digit);
    await tap("Enter score");
  }
}

/** Whoever throws first wins a leg from 301: 180, (60), 121. */
async function winLeg() {
  await enter(180, 60, 121);
  await tap("3 Darts");
}

const saves = () => api.requests.filter(({ method }) => method === "PUT");
const asks = () => api.requests.filter(({ method, path }) => method === "GET" && path === "/board").length;

describe("a tournament with groups (group-tournaments, D21, D46)", () => {
  it("says who marks the match and what's after it, and that the result goes into the table", async () => {
    cup = groupsTournament({
      scoring: { startingScore: 301, boardCount: 2, liveViewing: true },
      calls: { marker: { kind: "player", seat: 0, name: "Ann" }, upNext: { top: "Ann", bottom: "Dan", marker: { kind: "player", seat: 2, name: "Cat" } } },
    }, { bestOf: 1 });
    api.tournaments = [cup];
    scan();
    await heading(/Bob.*Cat/);
    expect(screen.getByText("Marker: Ann")).toBeInTheDocument();
    expect(screen.getByText("After this: Ann v Dan. Marker: Cat")).toBeInTheDocument();

    await start("Bob");
    await winLeg();

    expect(await screen.findByText("The result goes straight into the table.")).toBeInTheDocument();
  });

  it("says when a marker is needed, and nothing of what isn't known", async () => {
    cup = groupsTournament({ calls: { marker: { kind: "needed" }, upNext: { top: "Ann", bottom: "Dan", marker: null } } });
    api.tournaments = [cup];
    scan();
    await heading(/Bob.*Cat/);
    expect(screen.getByText("Marker needed")).toBeInTheDocument();
    expect(screen.getByText("After this: Ann v Dan")).toBeInTheDocument();
  });
});

describe("pairing a device", () => {
  it("swaps the link's code for a token, taking it out of the address, and shows the board's next match", async () => {
    const release = api.hold("POST", /pair$/);
    scan();
    expect(await heading("Pairing…")).toBeInTheDocument();
    expect(window.location.href).not.toContain("code");
    release();

    expect(await heading("Ann v Bob")).toBeInTheDocument();
    expect(screen.getByText("Friday Knockout · Board 1")).toBeInTheDocument();
    expect(screen.getByText("Semi-finals · Best of 1 · 301")).toBeInTheDocument();
    expect(localStorage.getItem(BOARD_TOKEN_KEY)).toBe(cup.tokens![1]);
    // It sends its token and nothing else: there's no user.
    expect(new Set(api.requests.map(({ authorization }) => authorization))).toEqual(new Set([undefined, `Board ${cup.tokens![1]}`]));
  });

  it("stays paired after a refresh", async () => {
    scan().unmount();
    await waitFor(() => expect(localStorage.getItem(BOARD_TOKEN_KEY)).not.toBeNull());

    render(<BoardScreen />);

    expect(await heading("Ann v Bob")).toBeInTheDocument();
  });

  it("says it isn't paired, and how to pair it, without a code or a token", async () => {
    render(<BoardScreen />);

    expect(await heading("This device isn't paired")).toBeInTheDocument();
    expect(api.requests).toEqual([]);
  });

  it("says a code that's been used can't be", async () => {
    window.history.replaceState(null, "", `/board#pair=${cup.tournamentId}.1.code-0`);
    render(<BoardScreen />);

    expect(await heading("This code can't be used")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("tries the code again when there was no connection", async () => {
    api.fail("POST", /pair$/, "network");
    scan();
    expect(await heading("Couldn't pair this device")).toBeInTheDocument();

    await tap("Try Again");

    expect(await heading("Ann v Bob")).toBeInTheDocument();
  });

  it("keeps the board it has if a code for another doesn't work, and moves to one that does", async () => {
    cup = scored({ scoring: { startingScore: 301, boardCount: 2 } });
    api.tournaments = [cup];
    scan();
    await heading("Ann v Bob");

    // Opened in the page that's open already.
    await act(async () => void (window.location.hash = "#pair=used"));
    act(() => void window.dispatchEvent(new HashChangeEvent("hashchange")));
    await heading("This code can't be used");
    await tap("Keep Current Board");
    expect(await heading("Ann v Bob")).toBeInTheDocument();

    window.location.hash = `#pair=${api.offerPairing(cup, 2)}`;
    act(() => void window.dispatchEvent(new HashChangeEvent("hashchange")));
    expect(await heading("Cat v Dan")).toBeInTheDocument();
    expect(screen.getByText("Friday Knockout · Board 2")).toBeInTheDocument();
  });

  it("carries on with its match when it's paired again to the same board", async () => {
    scan();
    await heading("Ann v Bob");
    await start("Ann");
    await enter(180);

    window.location.hash = `#pair=${api.offerPairing(cup, 1)}`;
    act(() => void window.dispatchEvent(new HashChangeEvent("hashchange")));

    expect(await screen.findByText("121")).toBeInTheDocument();
    await enter(60, 121);
    await tap("3 Darts");
    await waitFor(() => expect(cup.results[0]).toEqual({ top: 1, bottom: 0 }));
  });

  it("says so once it's been unpaired, and forgets its token", async () => {
    scan();
    await heading("Ann v Bob");
    cup.tokens = {};

    await pass(10_000);

    expect(await heading("This device is no longer paired")).toBeInTheDocument();
    expect(localStorage.getItem(BOARD_TOKEN_KEY)).toBeNull();
    const before = asks();
    await pass(60_000);
    expect(asks()).toBe(before);
  });

  it("takes on the token from another tab that it was paired again in", async () => {
    scan();
    await heading("Ann v Bob");
    const newer = `${cup.tournamentId}.1.token-newer`;
    cup.tokens = { 1: newer };
    localStorage.setItem(BOARD_TOKEN_KEY, newer);

    await pass(10_000);

    expect(await heading("Ann v Bob")).toBeInTheDocument();
    expect(localStorage.getItem(BOARD_TOKEN_KEY)).toBe(newer);
  });
});

describe("what a board shows between matches", () => {
  it("waits for the draw, asking once a minute, then shows its first match", async () => {
    cup = undrawnTournament({ scoring: { startingScore: 501, boardCount: 1 } });
    api.tournaments = [cup];
    scan();
    await heading("The draw hasn't been made yet");
    const before = asks();

    await pass(50_000);
    expect(asks()).toBe(before);
    api.tournaments = [Object.assign(cup, { players: undefined, lines: ["Ann", "Bob"], results: [null] })];
    fillBoards(cup);
    await pass(10_000);

    expect(await heading("Ann v Bob")).toBeInTheDocument();
    expect(screen.getByText("Final · Best of 3 · 501")).toBeInTheDocument();
  });

  it("waits while matches are left, says when there are none, and when it's closed, and keeps asking", async () => {
    scan();
    await heading("Ann v Bob");
    moveInSchedule(cup, 0, "hold");
    await pass(10_000);
    expect(await heading("Waiting for the next match…")).toBeInTheDocument();

    cup.schedule = { 0: { state: "waiting", board: 2 }, 1: { state: "waiting", board: 3 } };
    cup.results = [null, null, null];
    cup.scoring!.boardCount = 0;
    await pass(10_000);
    expect(await heading("This board has been closed")).toBeInTheDocument();

    cup.scoring!.boardCount = 1;
    cup.results = [{ walkover: "top" }, { walkover: "top" }, { walkover: "top" }];
    cup.schedule = {};
    await pass(10_000);
    expect(await heading("All games complete on this board")).toBeInTheDocument();

    cup.results = [null, null, null];
    fillBoards(cup);
    await pass(10_000);
    expect(await heading("Ann v Bob")).toBeInTheDocument();
  });

  it("keeps what it shows when the connection drops, says so, and asks at once when it's back", async () => {
    api.fail("GET", /^\/board$/, "network");
    scan();
    expect(await heading("No connection")).toBeInTheDocument();
    await pass(10_000);
    await heading("Ann v Bob");

    api.fail("GET", /^\/board$/, 500, 1);
    await pass(10_000);
    expect(await screen.findByText("No connection. Trying again…")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ann v Bob" })).toBeInTheDocument();
    act(() => void window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(screen.queryByText("No connection. Trying again…")).toBeNull());
  });

  it("doesn't ask while the page is hidden, and asks at once when it's back", async () => {
    scan();
    await heading("Ann v Bob");
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const before = asks();
    await pass(60_000);
    expect(asks()).toBe(before);

    visibility.mockReturnValue("visible");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(asks()).toBe(before + 1));
  });

  it("turns dark mode on between matches and off during one, without a menu", async () => {
    scan();
    await heading("Ann v Bob");

    await user().click(screen.getByRole("switch", { name: "Dark mode" }));
    expect(document.documentElement).toHaveClass("dark");
    expect(screen.getByRole("switch", { name: "Dark mode" })).toBeChecked();

    await start("Bob");
    const dark = screen.getByRole("switch", { name: "Dark mode" });
    expect(dark).toBeChecked();
    await user().click(dark);
    expect(document.documentElement).not.toHaveClass("dark");
    expect(dark).not.toBeChecked();
  });

  it("explains how to lock the device to the page", async () => {
    scan();
    await heading("Ann v Bob");

    await tap("Lock this device to its board");

    expect(within(screen.getByRole("alertdialog", { name: "Lock this device" })).getByText(/Guided Access/)).toBeInTheDocument();
  });
});

describe("scoring a match", () => {
  it("asks who throws first, scores it to the end, shows its stats, and goes on to the next", async () => {
    scan();
    await heading("Ann v Bob");
    await start("Bob");
    expect(screen.queryByRole("button", { name: "Menu" })).toBeNull();
    const asked = asks();

    await winLeg();

    const won = await screen.findByRole("alertdialog", { name: "Match won by Bob!" });
    expect(won).toHaveTextContent("The result goes straight into the bracket.");
    await tap("View Match Stats");
    expect(screen.getByText("Match Statistics")).toBeInTheDocument();
    expect(cup.results[0]).toEqual({ top: 0, bottom: 1 });
    expect(saves().map(({ path }) => path)).toEqual(["/board/matches/0"]);
    // Never while it was being scored.
    expect(asks()).toBe(asked);
    await tap("Next Match");

    expect(await heading("Cat v Dan")).toBeInTheDocument();
    await start("Cat");
    expect(screen.getAllByText("301")).toHaveLength(2);
    expect(localStorage.getItem(BOARD_MATCH_KEY)).toContain("Cat");
  });

  it("carries on mid-leg after a refresh", async () => {
    const page = scan();
    await heading("Ann v Bob");
    await start("Ann");
    await enter(180);
    page.unmount();

    render(<BoardScreen />);

    expect(await screen.findByText("121")).toBeInTheDocument();
  });

  it("takes over a match from another device, from its last finished leg", async () => {
    cup.format = { kind: "fixed", bestOf: 3 };
    const page = scan();
    await heading("Ann v Bob");
    await start("Ann");
    await winLeg();
    await enter(100);
    page.unmount();
    localStorage.clear();

    scan();

    expect(await screen.findByLabelText("Ann legs won: 1")).toBeInTheDocument();
    expect(screen.getAllByText("301")).toHaveLength(2);
  });

  it("sends each visit for viewers, if the tournament has live viewing (tournament-live-viewing, D12)", async () => {
    cup = scored({ scoring: { startingScore: 301, boardCount: 1, liveViewing: true } });
    api.tournaments = [cup];
    scan();
    await heading("Ann v Bob");
    await start("Ann");

    await enter(60, 45);
    await waitFor(() => expect(cup.currentLegs?.[0]).toMatchObject({ visits: { top: [{ score: 60 }], bottom: [{ score: 45 }] } }));
    const sent = api.requests.filter(({ path }) => path === "/board/matches/0/visits");
    expect(sent.map(({ body }) => (body as { visits: { top: unknown[]; bottom: unknown[] } }).visits.bottom.length)).toEqual([0, 1]);
    expect(sent[0]!.body).toMatchObject({ starter: "top", legs: { top: 0, bottom: 0 }, visits: { top: [{ score: 60, dartsAtDouble: 0 }] } });

    // The winning visit goes with the leg-end save, not on its own.
    await enter(120, 0);
    await enter(121);
    await tap("3 Darts");
    await waitFor(() => expect(saves().filter(({ path }) => path === "/board/matches/0")).toHaveLength(1));
    await pass(1000);
    expect(api.requests.filter(({ path }) => path === "/board/matches/0/visits")).toHaveLength(4);
  });

  describe("carrying on mid-leg (tournament-live-viewing, D18)", () => {
    beforeEach(() => {
      cup = scored({ scoring: { startingScore: 301, boardCount: 1, liveViewing: true }, format: { kind: "fixed", bestOf: 3 } });
      api.tournaments = [cup];
    });

    /** Waits until the board has kept the leg with this many visits a side. */
    const kept = (top: number, bottom: number) =>
      waitFor(() => expect(cup.currentLegs?.[0]?.visits).toMatchObject({ top: { length: top }, bottom: { length: bottom } }));
    const scores = () => within(screen.getByRole("region", { name: "Scores" }));
    /** Waits for the scoreboard, then for `text` on it. */
    const shows = async (text: string) => within(await screen.findByRole("region", { name: "Scores" })).findByText(text);

    it("carries on from the board's last visit on a device that takes over, sending above what the board kept", async () => {
      const page = scan();
      await heading("Ann v Bob");
      await start("Ann");
      await enter(60, 45);
      await kept(1, 1);
      page.unmount();
      localStorage.clear();
      // The last send came from a device whose clock was an hour ahead.
      cup.currentLegs![0]!.seq = Date.now() + 3_600_000;

      scan();

      expect(await shows("241")).toBeInTheDocument();
      expect(scores().getByText("256")).toBeInTheDocument();
      // Ann's turn: the board takes the next visit, so it was sent above the one it kept.
      await enter(100);
      await kept(2, 1);
      expect(scores().getByText("141")).toBeInTheDocument();
    });

    it("carries on from its own match after a refresh when that's further on: its last visit hadn't been sent", async () => {
      const page = scan();
      await heading("Ann v Bob");
      await start("Ann");
      await enter(60);
      await kept(1, 0);
      api.fail("PUT", /\/visits$/, "network");
      await enter(45);
      await pass(100);
      expect(cup.currentLegs![0]!.visits.bottom).toEqual([]);
      page.unmount();

      render(<BoardScreen />);

      expect(await shows("256")).toBeInTheDocument();
      expect(scores().getByText("241")).toBeInTheDocument();
    });

    it("carries on from the board's match after a refresh when that's further on: another device scored since", async () => {
      const page = scan();
      await heading("Ann v Bob");
      await start("Ann");
      await enter(60);
      await kept(1, 0);
      page.unmount();
      const visit = (score: number) => ({ score, dartsAtDouble: 0 });
      const { seq, attempt, legs } = cup.currentLegs![0]!;
      cup.currentLegs![0] = { attempt, legs, seq: seq + 1, starter: "top", visits: { top: [visit(60), visit(100)], bottom: [visit(45)] } };

      render(<BoardScreen />);

      expect(await shows("141")).toBeInTheDocument();
      expect(scores().getByText("256")).toBeInTheDocument();
    });

    it("starts the leg afresh on a device that takes over before its first visit", async () => {
      const page = scan();
      await heading("Ann v Bob");
      await start("Ann");
      await winLeg();
      await waitFor(() => expect(saves().filter(({ path }) => path === "/board/matches/0")).toHaveLength(1));
      page.unmount();
      localStorage.clear();

      scan();

      expect(await screen.findByLabelText("Ann legs won: 1")).toBeInTheDocument();
      expect(scores().getAllByText("301")).toHaveLength(2);
    });
  });

  it("sends no visits for a tournament without live viewing", async () => {
    scan();
    await heading("Ann v Bob");
    await start("Ann");
    await enter(60, 45);
    await pass(1000);
    expect(api.requests.filter(({ path }) => path.endsWith("/visits"))).toEqual([]);
  });

  it("says when a leg isn't saved, and sends it again without waiting for the next", async () => {
    cup.format = { kind: "fixed", bestOf: 3 };
    scan();
    await heading("Ann v Bob");
    await start("Ann");
    api.fail("PUT", /matches/, 500, 2);
    await winLeg();

    await pass(10_000);
    expect(await screen.findByText(/Not saved yet/)).toBeInTheDocument();
    await pass(10_000);
    await waitFor(() => expect(screen.queryByText(/Not saved yet/)).toBeNull());
    expect(cup.schedule![0]).toMatchObject({ legs: { top: 1, bottom: 0 } });
  });

  it("holds on to a result it can't send, and only asks for the next match once it has", async () => {
    scan();
    await heading("Ann v Bob");
    await start("Ann");
    api.fail("PUT", /matches/, "network", 3);
    await winLeg();
    await tap("View Match Stats");
    await pass(10_000);
    expect(await screen.findByText(/Not saved yet.*Keep this page open/)).toBeInTheDocument();
    const before = asks();
    await tap("Next Match");

    expect(await heading("The last match hasn't been saved yet")).toBeInTheDocument();
    expect(asks()).toBe(before);
    await pass(10_000);

    expect(await heading("Cat v Dan")).toBeInTheDocument();
    expect(cup.results[0]).toEqual({ top: 1, bottom: 0 });
  });

  it("waits for a save that's on its way before asking for the next match", async () => {
    scan();
    await heading("Ann v Bob");
    await start("Ann");
    const release = api.hold("PUT", /matches/);
    await winLeg();
    await tap("View Match Stats");
    await tap("Next Match");
    expect(await heading("Finding the next match…")).toBeInTheDocument();

    release();

    expect(await heading("Cat v Dan")).toBeInTheDocument();
    expect(saves()).toHaveLength(1);
  });

  it("stops when the organiser has abandoned the match, even as it's won, and then shows what's next", async () => {
    scan();
    await heading("Ann v Bob");
    await start("Ann");
    moveInSchedule(cup, 0, "hold");
    fillBoards(cup);
    await winLeg();

    expect(await heading("The organiser stopped this match")).toBeInTheDocument();
    expect(cup.results[0]).toBeNull();
    expect(localStorage.getItem(BOARD_MATCH_KEY)).toBeNull();
    await tap("Continue");
    await heading("Cat v Dan");
    await start("Cat");
    // Nothing of the match that was stopped is left over it.
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("stops when it's been unpaired", async () => {
    scan();
    await heading("Ann v Bob");
    await start("Ann");
    cup.tokens = {};
    await winLeg();

    expect(await heading("This device is no longer paired")).toBeInTheDocument();
  });

  it("doesn't start a match that has moved, and shows the one that took its place", async () => {
    scan();
    await heading("Ann v Bob");
    moveInSchedule(cup, 0, "hold");
    fillBoards(cup);

    await tap("Start Match");
    await tap("Ann");

    expect(await heading("Cat v Dan")).toBeInTheDocument();
    expect(toasts).toEqual([expect.objectContaining({ title: "This Match Has Moved" })]);
  });

  it("can start again after it couldn't", async () => {
    scan();
    await heading("Ann v Bob");
    api.fail("POST", /start$/, "network");
    await tap("Start Match");
    await tap("Ann");
    await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Start the Match" })]));

    await tap("Ann");

    expect(await screen.findByRole("button", { name: "Enter score" })).toBeInTheDocument();
  });
});

describe("the screen", () => {
  const release = vi.fn(async () => {});
  const request = vi.fn(async () => ({ release }));
  beforeEach(() => {
    request.mockClear().mockResolvedValue({ release });
    release.mockClear();
    Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, "wakeLock");
  });

  it("stays on while the device is paired, and again when the page comes back", async () => {
    const page = scan();
    await heading("Ann v Bob");
    expect(request).toHaveBeenCalledTimes(1);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(request).toHaveBeenCalledTimes(2);

    // Letting go of one that has gone already changes nothing.
    release.mockRejectedValueOnce(new Error("Released"));
    await act(async () => {});
    page.unmount();
    expect(release).toHaveBeenCalled();
  });

  it("isn't asked to while it isn't, nor while the page is hidden", async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    scan();
    await waitFor(() => expect(cup.tokens).toBeDefined());
    await pass(100);
    expect(request).not.toHaveBeenCalled();
  });

  it("lets go of a lock that comes too late, and puts up with being refused", async () => {
    request.mockRejectedValueOnce(new Error("Low battery"));
    const page = scan();
    await heading("Ann v Bob");
    let grant!: (lock: { release: typeof release }) => void;
    request.mockReturnValueOnce(new Promise((resolve) => (grant = resolve)));
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    page.unmount();
    expect(release).not.toHaveBeenCalled();
    await act(async () => grant({ release }));
    expect(release).toHaveBeenCalledOnce();
  });
});
