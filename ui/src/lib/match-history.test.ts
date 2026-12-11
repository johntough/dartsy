import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchMatchHistoryDetail,
  fetchMatchHistoryPage,
  formatCompletedAt,
  legRounds,
  loserLeft,
  matchAverage,
  playerName,
  resultText,
} from "@/lib/match-history";
import type { Leg } from "@/lib/types";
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
  it("gives the date and time it finished", () => {
    expect(formatCompletedAt("2026-12-10T12:30:00.000Z")).toMatch(/^Thu, 10 Dec 2026, \d\d:30$/);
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

  it("left the loser with what they hadn't scored", () => {
    expect(loserLeft(leg, 501)).toBe(361);
    expect(loserLeft({ ...leg, winner: "challenged" }, 501)).toBe(0);
  });
});
