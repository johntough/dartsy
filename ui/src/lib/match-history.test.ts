import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkoutCounts,
  fetchMatchHistoryDetail,
  fetchMatchHistoryPage,
  formatCompletedDate,
  legRounds,
  loserLeft,
  winnerDarts,
  matchAverage,
  playerName,
  resultText,
} from "@/lib/match-history";
import type { Leg, LegSide } from "@/lib/types";
import { api, historyMatch, resetFakes } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);

beforeEach(() => resetFakes());

const match = historyMatch("m1", "2026-12-10T18:30:00.000Z");

describe("fetchMatchHistoryPage", () => {
  it("fetches the first page, then the one after a cursor, URL-encoded", async () => {
    api.history = [match];

    const { legs, ...entry } = match;
    expect(legs).toHaveLength(3);
    expect(await fetchMatchHistoryPage(null)).toEqual({ matches: [entry], nextCursor: null });
    await fetchMatchHistoryPage("a b/c").catch(() => {});

    expect(api.requests.map((r) => r.path)).toEqual(["/user/me/matches", "/user/me/matches?cursor=a%20b%2Fc"]);
  });

  it("throws when it can't be loaded, or isn't a page", async () => {
    api.fail("GET", /matches/, 500);
    await expect(fetchMatchHistoryPage(null)).rejects.toThrow("HTTP 500");

    api.history = [{ ...match, won: "yes" } as never];
    await expect(fetchMatchHistoryPage(null)).rejects.toThrow();
  });
});

describe("fetchMatchHistoryDetail", () => {
  it("fetches a match with its legs, by its URL-encoded ID", async () => {
    api.history = [{ ...match, matchId: "m 1" }];

    expect(await fetchMatchHistoryDetail("m 1")).toEqual({ ...match, matchId: "m 1" });
    expect(api.requests.map((r) => r.path)).toEqual(["/user/me/matches/m%201"]);
  });

  it("throws for a match it can't load", async () => {
    await expect(fetchMatchHistoryDetail("missing")).rejects.toThrow("HTTP 404");
  });
});

describe("showing a match", () => {
  it("gives the day it finished, without the time", () => {
    expect(formatCompletedDate("2026-12-11T12:30:00.000Z")).toBe("Fri, 11 Dec, 2026");
  });

  it("gives the result from the player's side, with the legs", () => {
    expect(resultText(match)).toBe("Won 2–1");
    expect(resultText({ ...match, won: false, player: { ...match.player, legsWon: 0 }, opponent: { ...match.opponent, legsWon: 2 } })).toBe(
      "Lost 0–2",
    );
  });

  it("gives a player's three-dart average, 0 before a dart", () => {
    expect(matchAverage({ ...match.player, totalMatchScore: 501, totalMatchDartsThrown: 15 })).toBeCloseTo(100.2);
    expect(matchAverage({ ...match.player, totalMatchScore: 0, totalMatchDartsThrown: 0 })).toBe(0);
  });

  it("names a player, or uses the stand-in when they had no name", () => {
    expect(playerName(match.opponent, "Opponent")).toBe("Bob");
    expect(playerName({ ...match.opponent, name: null }, "Opponent")).toBe("Opponent");
    expect(playerName({ ...match.opponent, name: "  " }, "Opponent")).toBe("Opponent");
    expect(playerName({ ...match.opponent, name: " Bob " }, "Opponent")).toBe("Bob");
  });
});

describe("a leg", () => {
  const leg: Leg = { starter: "challenged", winner: "initiator", checkoutDarts: 1, initiator: [180, 180, 141], challenged: [60, 60, 20] };

  it("is shown a round per row, with a gap where a player didn't throw", () => {
    expect(legRounds(leg)).toEqual([
      { initiator: 180, challenged: 60 },
      { initiator: 180, challenged: 60 },
      { initiator: 141, challenged: 20 },
    ]);
    expect(legRounds({ ...leg, starter: "initiator", challenged: [60, 60] })).toEqual([
      { initiator: 180, challenged: 60 },
      { initiator: 180, challenged: 60 },
      { initiator: 141, challenged: undefined },
    ]);
    expect(legRounds({ ...leg, winner: "challenged", initiator: [100], challenged: [301, 200] })).toEqual([
      { initiator: 100, challenged: 301 },
      { initiator: undefined, challenged: 200 },
    ]);
  });

  it("adds up each player's checkout counts from the legs that kept them", () => {
    const won = (winner: LegSide, initiator: number, challenged: number): Leg => ({ ...leg, winner, dartsAtDouble: { initiator, challenged } });

    expect(checkoutCounts([won("initiator", 3, 1), won("challenged", 2, 1), won("initiator", 1, 0)])).toEqual({
      initiator: { hit: 2, darts: 6 },
      challenged: { hit: 1, darts: 2 },
    });
    // A leg from before checkout % is left out, hit and all.
    expect(checkoutCounts([leg, won("challenged", 0, 2)])).toEqual({
      initiator: { hit: 0, darts: 0 },
      challenged: { hit: 1, darts: 2 },
    });
    expect(checkoutCounts([leg])).toBeUndefined();
    expect(checkoutCounts([])).toBeUndefined();
  });

  it("left the loser with what they hadn't scored", () => {
    expect(loserLeft(leg, 501)).toBe(361);
    expect(loserLeft({ ...leg, winner: "challenged" }, 501)).toBe(0);
  });

  it("counts the winner's darts: three a visit, and the checkout's in the last", () => {
    expect(winnerDarts(leg)).toBe(7);
    expect(winnerDarts({ ...leg, winner: "challenged", checkoutDarts: 2, challenged: [60, 60, 20, 361] })).toBe(11);
  });
});
