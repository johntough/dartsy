import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import jsQR from "jsqr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHECK_MS, RENEW_MS } from "@/components/pairing-qr-sheet";
import TournamentView from "@/components/tournament-view";
import { REFRESH_MS, SCORED_REFRESH_MS } from "@/hooks/use-tournament";
import type { Champion } from "@/lib/tournament-boards";
import { type FakeTournament, moveInSchedule } from "@/test/fake-tournaments";
import { api, fakeTournament, historyMatch, resetFakes, toasts, undrawnTournament } from "@/test/fakes";

/*
 * A tournament scored on boards, on its page (spec: tournament-board-scoring, D13-D17, D33, D34). Its bracket, results
 * and management otherwise are in tournament-view.test.tsx.
 */

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);

const ID = "00000000-0000-4000-8000-000000000001";
const MINE = { creatorSubject: "sub-alice", creatorName: "Alice" };
/** Ann v Bob is being played on Board 1 and Cat v Dan waits for Board 2, unless it's changed. */
const scored = (change: Partial<FakeTournament> = {}) =>
  fakeTournament({
    scoring: { startingScore: 501, boardCount: 2 },
    schedule: { 0: { state: "live", board: 1, legs: { top: 1, bottom: 0 } }, 1: { state: "waiting", board: 2 } },
    ...change,
  });

beforeEach(() => {
  resetFakes();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const renderView = () => render(<TournamentView tournamentId={ID} onBack={vi.fn()} />);
const stored = () => api.tournaments[0]!;
const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const sheet = () => screen.getByRole("alertdialog");
const inSheet = (name: string | RegExp) => within(sheet()).getByRole("button", { name });
const actions = () => within(sheet()).getAllByRole("button").map((button) => button.textContent || button.getAttribute("aria-label"));
const openMatch = async (name: RegExp) => {
  await userEvent.click(await screen.findByRole("button", { name }));
  return sheet();
};
const closed = () => waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
const changes = () => api.requests.filter((request) => request.method !== "GET").map(({ method, path, body }) => ({ method, path, body }));

describe("the bracket", () => {
  it("says where each match is, with the legs of one being played, for anyone", async () => {
    api.tournaments = [scored()];
    renderView();

    const live = await screen.findByRole("button", { name: "Semi-finals: Ann 1, Bob 0. Live on Board 1. View match" });
    expect(within(live).getByText("Live · Board 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Semi-finals: Cat against Dan. Waiting on Board 2. View match" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Final: to be decided against to be decided" })).toBeInTheDocument();
    expect(screen.getByText("501, scored on 2 boards")).toBeInTheDocument();
    expect(screen.getByText("Select a match to see more about it.")).toBeInTheDocument();
  });

  it("has no score until the legs of a match that's just started are known", async () => {
    api.tournaments = [scored({ schedule: { 0: { state: "live", board: 1 }, 1: { state: "held" } } })];
    renderView();

    expect(await screen.findByRole("button", { name: "Semi-finals: Ann against Bob. Live on Board 1. View match" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Semi-finals: Cat against Dan. On hold. View match" })).toBeInTheDocument();
  });

  it("is loaded again every 30 seconds while it's being scored, and every minute once it's finished", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.tournaments = [scored()];
    renderView();
    await screen.findByText("Live · Board 1");

    stored().schedule![0] = { state: "live", board: 1, legs: { top: 1, bottom: 1 } };
    await act(() => vi.advanceTimersByTimeAsync(SCORED_REFRESH_MS));
    expect(await screen.findByRole("button", { name: /Ann 1, Bob 1/ })).toBeInTheDocument();

    api.tournaments = [scored({ results: Array(3).fill({ top: 2, bottom: 0 }), schedule: {}, version: 2 })];
    await act(() => vi.advanceTimersByTimeAsync(SCORED_REFRESH_MS));
    await screen.findByText("Ann wins!");
    const loads = api.requests.length;
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS - 5_000));
    expect(api.requests).toHaveLength(loads);
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(api.requests).toHaveLength(loads + 1);
  });

  it("says how it will be scored before the draw", async () => {
    api.tournaments = [undrawnTournament({ scoring: { startingScore: 701, boardCount: 1 } })];
    renderView();

    expect(await screen.findByText("701, scored on 1 board")).toBeInTheDocument();
  });
});

describe("a match's sheet", () => {
  it("shows anyone the match, with nothing to change", async () => {
    api.tournaments = [scored()];
    renderView();

    const open = await openMatch(/Ann 1, Bob 0/);

    expect(within(open).getByRole("heading", { name: "Semi-finals" })).toBeInTheDocument();
    expect(within(open).getByText("Best of 3")).toBeInTheDocument();
    expect(within(open).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Ann1", "Bob0"]);
    expect(within(open).getByRole("status")).toHaveTextContent("Live · Board 1");
    expect(actions()).toEqual(["Close"]);
    await userEvent.click(inSheet("Close"));
    await closed();
  });

  it("keeps up with the board while it's open", async () => {
    api.tournaments = [scored(MINE)];
    renderView();
    await openMatch(/Ann 1, Bob 0/);
    expect(inSheet("Abandon Match")).toBeInTheDocument();

    api.tournaments = [scored({ ...MINE, results: [{ top: 2, bottom: 0 }, null, null], stats: { 0: historyMatch("m", "") }, schedule: {}, version: 2 })];
    act(() => window.dispatchEvent(new Event("focus")));

    await waitFor(() => expect(within(sheet()).getByRole("status")).toHaveTextContent("Finished"));
    expect(actions()).toEqual(["Rename Ann", "Rename Bob", "View Stats", "Change Result", "Close"]);
  });

  it("shows a match's stats, leg by leg, and goes back to the bracket where it was", async () => {
    api.tournaments = [scored({ results: [{ top: 2, bottom: 1 }, null, null], stats: { 0: historyMatch("m", "2026-12-18T20:00:00.000Z") }, schedule: {} })];
    renderView();
    await openMatch(/Ann 2, Bob 1/);
    Object.defineProperty(window, "scrollY", { value: 480, configurable: true });

    await userEvent.click(inSheet("View Stats"));

    expect(await screen.findByRole("heading", { level: 1, name: "Won 2–1 vs Bob" })).toBeInTheDocument();
    expect(api.requests.at(-1)?.path).toBe(`/tournaments/${ID}/matches/0/stats`);
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await userEvent.click((await screen.findAllByRole("button", { name: "Back to Tournament" }))[0]!);
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 480);
    expect(screen.queryByRole("button", { name: "Back to Tournament" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Friday Knockout" })).toBeInTheDocument();
  });

  it("can try a match's stats again", async () => {
    api.tournaments = [scored({ results: [{ top: 2, bottom: 1 }, null, null], stats: { 0: historyMatch("m", "2026-12-18T20:00:00.000Z") }, schedule: {} })];
    renderView();
    await openMatch(/Ann 2, Bob 1/);
    api.fail("GET", /stats$/, 500);
    await userEvent.click(inSheet("View Stats"));

    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));

    await waitFor(() => expect(screen.queryByRole("button", { name: "Try again" })).toBeNull());
    expect(await screen.findAllByText("Alice")).not.toHaveLength(0);
  });

  describe("for the organiser", () => {
    beforeEach(() => {
      api.tournaments = [scored(MINE)];
    });

    it("enters a result for a match that's waiting", async () => {
      renderView();
      await openMatch(/Cat against Dan/);
      await userEvent.click(inSheet("Enter Result"));
      await userEvent.click(within(sheet()).getAllByRole("button", { name: "Walkover" })[0]!);
      await userEvent.click(inSheet("Save Result"));

      await closed();
      expect(changes()).toEqual([
        { method: "PUT", path: `/tournaments/${ID}/matches/1`, body: { result: { walkover: "top" }, expectedVersion: 1 } },
      ]);
    });

    it("goes back to the match from its result", async () => {
      renderView();
      await openMatch(/Cat against Dan/);
      await userEvent.click(inSheet("Enter Result"));
      await userEvent.click(inSheet("Cancel"));

      expect(inSheet("Put on Hold")).toBeInTheDocument();
      expect(changes()).toEqual([]);
    });

    it("goes back to the match if a board starts it while its result is being entered", async () => {
      renderView();
      await openMatch(/Cat against Dan/);
      await userEvent.click(inSheet("Enter Result"));
      Object.assign(stored(), { schedule: { ...stored().schedule, 1: { state: "live", board: 2 } }, version: 2 });
      act(() => window.dispatchEvent(new Event("focus")));

      await waitFor(() => expect(within(sheet()).getByRole("status")).toHaveTextContent("Live · Board 2"));
      expect(within(sheet()).queryByRole("button", { name: "Enter Result" })).toBeNull();
    });

    it("says a corrected result is", async () => {
      api.tournaments = [scored({ ...MINE, results: [{ top: 2, bottom: 1 }, null, null], stats: { 0: historyMatch("m", "") }, schedule: {} })];
      renderView();
      await openMatch(/Ann 2, Bob 1/);
      await userEvent.click(inSheet("Change Result"));
      await userEvent.click(within(sheet()).getByRole("button", { name: "One leg fewer for Bob" }));
      await userEvent.click(inSheet("Save Result"));
      await closed();

      await openMatch(/Ann 2, Bob 0\. Corrected by organiser/);
      expect(within(sheet()).getByRole("status")).toHaveTextContent("Result corrected by the organiser");
      expect(within(sheet()).queryByRole("button", { name: "View Stats" })).toBeNull();
    });

    it("can't change a result while the winner's next match is being played", async () => {
      api.tournaments = [scored({ ...MINE, results: [{ top: 2, bottom: 1 }, { top: 2, bottom: 1 }, null], schedule: { 2: { state: "live", board: 1 } } })];
      renderView();
      await openMatch(/Ann 2, Bob 1/);

      expect(within(sheet()).getByText(/can't be changed while the winner's next match/)).toBeInTheDocument();
      expect(actions()).toEqual(["Rename Ann", "Rename Bob", "Close"]);
    });

    it("puts a match on hold, and back in the queue", async () => {
      renderView();
      await openMatch(/Cat against Dan/);
      await userEvent.click(inSheet("Put on Hold"));
      await closed();

      await openMatch(/Cat against Dan\. On hold/);
      expect(actions()).toEqual(["Rename Cat", "Rename Dan", "Enter Result", "Move to Another Board", "Put Back in the Queue", "Close"]);
      await userEvent.click(inSheet("Put Back in the Queue"));
      await closed();

      expect(await screen.findByRole("button", { name: /Cat against Dan\. Waiting on Board 2/ })).toBeInTheDocument();
      expect(changes().map(({ path, body }) => [path, body])).toEqual([
        [`/tournaments/${ID}/matches/1/schedule`, { to: "hold", expectedVersion: 1 }],
        [`/tournaments/${ID}/matches/1/schedule`, { to: "queue", expectedVersion: 2 }],
      ]);
    });

    it("moves a match to another board, saying what's waiting there", async () => {
      api.tournaments = [
        fakeTournament({
          ...MINE,
          players: ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"],
          scoring: { startingScore: 501, boardCount: 4 },
          schedule: { 0: { state: "live", board: 1 }, 1: { state: "waiting", board: 2 }, 2: { state: "waiting", board: 3 }, 3: { state: "held" } },
        }),
      ];
      renderView();
      await openMatch(/Cat against Dan/);
      await userEvent.click(inSheet("Move to Another Board"));
      expect(actions()).toEqual(["Board 3Swaps with Eve v Fay", "Board 4", "Cancel"]);
      await userEvent.click(inSheet("Cancel"));
      await userEvent.click(inSheet("Move to Another Board"));
      await userEvent.click(inSheet(/^Board 3/));
      await closed();

      expect(await screen.findByRole("button", { name: /Cat against Dan\. Waiting on Board 3/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Eve against Fay\. Waiting on Board 2/ })).toBeInTheDocument();

      // One that isn't on a board has no place to swap.
      await openMatch(/Gus against Hal/);
      await userEvent.click(inSheet("Move to Another Board"));
      expect(actions()).toContain("Board 3Back to the queue: Cat v Dan");
    });

    it("abandons a match that's being played, once confirmed", async () => {
      renderView();
      await openMatch(/Ann 1, Bob 0/);
      expect(actions()).toEqual(["Rename Ann", "Rename Bob", "Abandon Match", "Close"]);
      await userEvent.click(inSheet("Abandon Match"));
      expect(within(sheet()).getByText(/Scores for this match will be lost/)).toBeInTheDocument();
      await userEvent.click(inSheet("Keep Playing"));
      expect(changes()).toEqual([]);

      await userEvent.click(inSheet("Abandon Match"));
      await userEvent.click(inSheet("Abandon Match"));
      await closed();

      expect(changes()).toEqual([
        { method: "PUT", path: `/tournaments/${ID}/matches/0/schedule`, body: { to: "hold", expectedVersion: 1 } },
      ]);
      expect(await screen.findByRole("button", { name: /Ann against Bob\. On hold/ })).toBeInTheDocument();
    });

    it("stays open, to try again, when a move can't be saved", async () => {
      renderView();
      await openMatch(/Cat against Dan/);
      api.fail("PUT", /schedule$/, 500);
      await userEvent.click(inSheet("Put on Hold"));

      await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Move the Match" })]));
      expect(inSheet("Put on Hold")).toBeEnabled();
    });

    it("shows the latest when a board changed the tournament first", async () => {
      renderView();
      await openMatch(/Cat against Dan/);
      Object.assign(stored(), { version: 2, schedule: { ...stored().schedule, 1: { state: "live", board: 2 } } });
      await userEvent.click(inSheet("Put on Hold"));

      await closed();
      expect(toasts).toEqual([expect.objectContaining({ title: "This Tournament Was Updated Elsewhere" })]);
      expect(await screen.findByRole("button", { name: /Cat against Dan\. Live on Board 2/ })).toBeInTheDocument();
    });

    it("renames a player", async () => {
      renderView();
      await openMatch(/Cat against Dan/);
      await userEvent.click(inSheet("Rename Cat"));
      await userEvent.clear(screen.getByRole("textbox", { name: "Name" }));
      await userEvent.type(screen.getByRole("textbox", { name: "Name" }), "Catherine");
      await userEvent.click(inSheet("Save Name"));

      await closed();
      expect(await screen.findByRole("button", { name: /Catherine against Dan/ })).toBeInTheDocument();
    });
  });
});

describe("the boards panel", () => {
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const row = (board: number) => screen.getByRole("listitem", { name: `Board ${board}` });

  beforeEach(() => {
    api.tournaments = [scored({ ...MINE, paired: { 1: { pairedAt: minutesAgo(60), lastSeenAt: minutesAgo(5) } } })];
  });

  it("shows each board's device and match", async () => {
    renderView();
    await screen.findByRole("heading", { name: "Boards" });

    expect(within(row(1)).getByText("Paired. Seen 5 minutes ago")).toBeInTheDocument();
    expect(within(row(1)).getByText("Playing: Ann v Bob")).toBeInTheDocument();
    expect(within(row(2)).getByText("Not paired")).toBeInTheDocument();
    expect(within(row(2)).getByText("Next: Cat v Dan")).toBeInTheDocument();
  });

  it.each([
    ["anyone else", scored()],
    ["a draw-only tournament", fakeTournament(MINE)],
    ["a finished tournament", scored({ ...MINE, results: Array(3).fill({ top: 2, bottom: 0 }), schedule: {} })],
  ])("isn't there for %s", async (_, tournament) => {
    api.tournaments = [tournament];
    renderView();
    await screen.findByRole("heading", { name: "Friday Knockout" });
    expect(screen.queryByRole("heading", { name: "Boards" })).toBeNull();
  });

  it("changes the number of boards, from 1 to 8", async () => {
    renderView();
    await screen.findByRole("heading", { name: "Boards" });
    await click("One board more");
    await waitFor(() => expect(row(3)).toBeInTheDocument());
    await click("One board fewer");
    await waitFor(() => expect(screen.queryByRole("listitem", { name: "Board 3" })).toBeNull());
    expect(changes().map(({ body }) => body)).toEqual([
      { boardCount: 3, expectedVersion: 1 },
      { boardCount: 2, expectedVersion: 2 },
    ]);

    await click("One board fewer");
    await waitFor(() => expect(screen.getByRole("button", { name: "One board fewer" })).toBeDisabled());
    for (let count = 1; count < 8; count++) {
      await waitFor(() => expect(screen.getByRole("button", { name: "One board more" })).toBeEnabled());
      await click("One board more");
    }
    await waitFor(() => expect(screen.getByRole("status", { name: "Number of boards" })).toHaveTextContent("8"));
    expect(screen.getByRole("button", { name: "One board more" })).toBeDisabled();
  });

  it("unpairs a board, once confirmed", async () => {
    renderView();
    await screen.findByRole("heading", { name: "Boards" });
    await click("Unpair Board 1");
    await userEvent.click(inSheet("Keep It"));
    expect(changes()).toEqual([]);

    await click("Unpair Board 1");
    await userEvent.click(inSheet("Unpair"));

    await waitFor(() => expect(within(row(1)).getByText("Not paired")).toBeInTheDocument());
    expect(changes()).toEqual([{ method: "DELETE", path: `/tournaments/${ID}/boards/1/pairing`, body: undefined }]);
  });

  it("says when a board can't be unpaired", async () => {
    renderView();
    await screen.findByRole("heading", { name: "Boards" });
    api.fail("DELETE", /pairing$/, 500);
    await click("Unpair Board 1");
    await userEvent.click(inSheet("Unpair"));

    await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Unpair the Board" })]));
    expect(within(row(1)).getByText(/^Paired/)).toBeInTheDocument();
  });

  describe("pairing", () => {
    /** The link a device reads from the QR code on screen. */
    const scanned = () => {
      const code = screen.getByRole("img", { name: /^QR code/ });
      const size = Number(code.getAttribute("viewBox")!.split(" ")[2]);
      const SCALE = 4;
      const width = size * SCALE;
      const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
      for (const [, x, y] of code.querySelector("path")!.getAttribute("d")!.matchAll(/M(\d+) (\d+)h/g)) {
        for (let dy = 0; dy < SCALE; dy++) {
          const start = ((Number(y) * SCALE + dy) * width + Number(x) * SCALE) * 4;
          for (let dx = 0; dx < SCALE; dx++) pixels.fill(0, start + dx * 4, start + dx * 4 + 3);
        }
      }
      return jsQR(pixels, width, width)?.data;
    };
    const link = (board: number, n: number) => `${window.location.origin}/board#pair=${ID}.${board}.code-${n}`;

    it("shows a code to scan, replaced before it runs out, and says when a device has used it", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      renderView();
      await screen.findByRole("heading", { name: "Boards" });
      await click("Pair Board 2");
      await screen.findByRole("img", { name: "QR code to pair Board 2" });
      expect(scanned()).toBe(link(2, 1));
      expect(within(sheet()).queryByText(/The device paired now/)).toBeNull();

      await act(() => vi.advanceTimersByTimeAsync(RENEW_MS + CHECK_MS));
      await waitFor(() => expect(scanned()).toBe(link(2, 2)));

      stored().paired![2] = { pairedAt: minutesAgo(0), lastSeenAt: minutesAgo(0) };
      await act(() => vi.advanceTimersByTimeAsync(CHECK_MS));
      expect(await screen.findByRole("heading", { name: "Board 2 is Paired" })).toBeInTheDocument();
      expect(screen.queryByRole("img", { name: /^QR code/ })).toBeNull();

      // No more codes once it's paired.
      await act(() => vi.advanceTimersByTimeAsync(2 * RENEW_MS));
      expect(api.pairings).toBe(2);
      await userEvent.click(inSheet("Done"));
      await closed();
      expect(within(row(2)).getByText(/^Paired\. Seen/)).toBeInTheDocument();
    });

    it("re-pairs a board, whose device carries on until another scans the code", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      renderView();
      await screen.findByRole("heading", { name: "Boards" });
      await click("Re-pair Board 1");
      await screen.findByRole("img", { name: "QR code to pair Board 1" });
      expect(within(sheet()).getByText(/The device paired now carries on/)).toBeInTheDocument();

      await act(() => vi.advanceTimersByTimeAsync(CHECK_MS));
      expect(screen.getByRole("heading", { name: "Pair Board 1" })).toBeInTheDocument();
      await userEvent.click(inSheet("Cancel"));
      await closed();
      await act(() => vi.advanceTimersByTimeAsync(RENEW_MS + CHECK_MS));
      expect(api.pairings).toBe(1);
    });

    it("can be tried again when a code can't be made", async () => {
      renderView();
      await screen.findByRole("heading", { name: "Boards" });
      api.fail("POST", /pairing$/, "network");
      await click("Pair Board 2");

      await userEvent.click(await screen.findByRole("button", { name: "Try again" }));

      await screen.findByRole("img", { name: "QR code to pair Board 2" });
      expect(scanned()).toBe(link(2, 1));
    });
  });
});

describe("the winner's stats", () => {
  const champion: Champion = {
    name: "Ann",
    legsWon: 4,
    legsLost: 1,
    run: [
      { matchIndex: 0, round: "Semi-finals", opponent: "Bob", legs: { won: 2, lost: 1 }, hasStats: true },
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
  const finished = (championStats: Champion, change: Partial<FakeTournament> = {}) =>
    fakeTournament({ results: [{ top: 2, bottom: 1 }, { top: 2, bottom: 0 }, { walkover: "top" }], championStats, ...change });
  const open = () => screen.findByRole("button", { name: /Ann wins! View stats/ }).then((banner) => userEvent.click(banner));
  const stat = (label: string) => within(sheet()).getByText(label).nextElementSibling?.textContent;

  it("open from the winner's name: their matches and scoring", async () => {
    api.tournaments = [finished(champion, { stats: { 0: historyMatch("m", "2026-12-18T20:00:00.000Z") } })];
    renderView();
    await open();

    expect(await screen.findByText("Won 4 legs, lost 1")).toBeInTheDocument();
    expect(within(sheet()).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Semi-finalsv Bob2–1View stats", "Finalv CatW/O"]);
    expect(within(sheet()).getByText("From 1 of 2 matches")).toBeInTheDocument();
    expect(
      ["Three-dart average", "First 9 average", "Checkout %", "Highest checkout", "Best leg (darts)", "180s", "140+", "100+"].map(stat),
    ).toEqual(["95.54", "88.89", "50.0% (2/4)", "120", "13", "1", "2", "3"]);

    // One of its matches opens, and Back returns to the winner.
    await userEvent.click(inSheet(/v Bob.*View stats/));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await userEvent.click((await screen.findAllByRole("button", { name: "Back to Tournament" }))[0]!);
    expect(await screen.findByText("Won 4 legs, lost 1")).toBeInTheDocument();
    await userEvent.click(inSheet("Close"));
    await closed();
  });

  it("are their matches alone when none was scored in Dartsy", async () => {
    api.tournaments = [finished({ ...champion, legsWon: 1, stats: null })];
    renderView();
    await open();

    expect(await screen.findByText("Won 1 leg, lost 1")).toBeInTheDocument();
    expect(within(sheet()).getByText("Scoring stats are only recorded for matches scored in Dartsy.")).toBeInTheDocument();
    expect(within(sheet()).queryByText("Three-dart average")).toBeNull();
  });

  it.each([200, 500])("can be closed while they're loading, with Escape (then a %i)", async (status) => {
    api.tournaments = [finished(champion)];
    renderView();
    const release = api.hold("GET", /champion$/);
    if (status === 500) api.tournaments[0]!.championStats = undefined;
    await open();
    expect(within(sheet()).getByRole("status", { name: "Loading the winner's stats" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await closed();

    await act(async () => release());
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("can be tried again", async () => {
    api.tournaments = [finished(champion)];
    renderView();
    api.fail("GET", /champion$/, 500);
    await open();

    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Won 4 legs, lost 1")).toBeInTheDocument();
  });
});

it("the fake swaps and returns matches as tournament-service does", () => {
  const tournament = scored({ schedule: { 0: { state: "waiting", board: 1 }, 1: { state: "waiting", board: 2 } } });
  moveInSchedule(tournament, 0, { board: 2 });
  expect(tournament.schedule).toEqual({ 0: { state: "waiting", board: 2 }, 1: { state: "waiting", board: 1 } });
});
