import { describe, expect, it } from "vitest";
import type { BracketMatch } from "@/lib/tournament";
import {
  boardChoices,
  type Champion,
  findMatch,
  isLive,
  isWatchable,
  lastSeenText,
  matchAction,
  matchOnBoard,
  matchStatus,
  readChampion,
  readPairing,
  resultLock,
  statsCoverage,
} from "@/lib/tournament-boards";
import { historyMatch } from "@/test/fake-match-engine";
import { type FakeTournament, fakeTournament, view } from "@/test/fake-tournaments";

/** Eight players: quarter-finals 0-3, semi-finals 4 and 5, the final 6. */
const scored = (change: Partial<FakeTournament> = {}) =>
  view(
    fakeTournament({
      players: ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"],
      scoring: { startingScore: 501, boardCount: 3 },
      ...change,
    }),
    "sub-bob",
  );
const won = { top: 2, bottom: 0 };
const match = (tournament: ReturnType<typeof scored>, index: number) => findMatch(tournament.rounds, index)!.match;

describe("matchStatus", () => {
  const status = (change: Partial<BracketMatch>) => matchStatus({ ...match(scored({ schedule: {} }), 0), ...change });

  it("says where a match is", () => {
    expect(status({ schedule: { state: "waiting", board: 3 } })).toBe("Waiting · Board 3");
    expect(status({ schedule: { state: "live", board: 2 } })).toBe("Live · Board 2");
    expect(status({ schedule: { state: "held" } })).toBe("On hold");
  });

  it("says when a result was corrected, and nothing when there's nothing to say", () => {
    expect(status({ schedule: null, corrected: true, state: "played" })).toBe("Corrected by organiser");
    expect(status({ schedule: null, state: "played" })).toBeNull();
    // Corrected, then cleared.
    expect(status({ schedule: null, corrected: true })).toBeNull();
  });
});

describe("isLive", () => {
  it("is only a match being played", () => {
    const tournament = scored({ schedule: { 0: { state: "live", board: 1 }, 1: { state: "waiting", board: 2 } } });
    expect([0, 1, 2].map((index) => isLive(match(tournament, index)))).toEqual([true, false, false]);
  });
});

describe("isWatchable (tournament-live-viewing, D15)", () => {
  it("is a match being played in a tournament with live viewing", () => {
    const schedule = { 0: { state: "live" as const, board: 1 }, 1: { state: "waiting" as const, board: 2 } };
    const watched = scored({ schedule, scoring: { startingScore: 501, boardCount: 3, liveViewing: true } });
    expect([0, 1, 2].map((index) => isWatchable(watched, match(watched, index)))).toEqual([true, false, false]);

    const unwatched = scored({ schedule });
    expect(isWatchable(unwatched, match(unwatched, 0))).toBe(false);
    expect(isWatchable({ scoring: null }, match(watched, 0))).toBe(false);
  });
});

describe("matchAction (group-tournaments, D50)", () => {
  /** What each of a tournament's quarter-finals and the final opens: live, waiting, played on a board, by hand, unknown. */
  const actions = (viewer: string, isVisitor = false, change: Partial<FakeTournament> = {}) => {
    const tournament = view(
      fakeTournament({
        players: ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"],
        creatorSubject: "sub-bob",
        scoring: { startingScore: 501, boardCount: 3, liveViewing: true },
        schedule: { 0: { state: "live", board: 1 }, 1: { state: "waiting", board: 2 } },
        results: [null, null, won, won, null, null, null],
        stats: { 2: historyMatch("m", "2026-12-11T20:00:00.000Z") },
        ...change,
      }),
      viewer,
    );
    return [0, 1, 2, 3, 6].map((index) => matchAction(tournament, match(tournament, index), isVisitor));
  };

  it("is the match's sheet for whoever runs it", () => {
    expect(actions("sub-bob")).toEqual(["match", "match", "match", "match", null]);
  });

  it("is only what there is to see for anyone else", () => {
    expect(actions("sub-alice")).toEqual(["watch", null, "stats", null, null]);
    expect(actions("sub-alice", false, { scoring: { startingScore: 501, boardCount: 3 } })).toEqual([null, null, "stats", null, null]);
  });

  it("is the sheet of a live match for a visitor, to log in from", () => {
    expect(actions("", true)).toEqual(["match", null, "stats", null, null]);
  });

  it("is the result, for whoever runs one that isn't scored on boards, and nothing for anyone else", () => {
    const drawOnly = { scoring: undefined, schedule: undefined, stats: undefined };
    expect(actions("sub-bob", false, drawOnly)).toEqual(["result", "result", "result", "result", null]);
    expect(actions("sub-alice", false, drawOnly)).toEqual([null, null, null, null, null]);
  });

  it("is nothing for a match that doesn't count, though a board scored it", () => {
    const tournament = scored();
    expect(matchAction({ ...tournament, manage: null }, { ...match(tournament, 0), state: "void", hasStats: true }, false)).toBeNull();
  });
});

describe("findMatch", () => {
  it("finds a match in any round, with its round", () => {
    const { rounds } = scored();
    expect(findMatch(rounds, 5)).toEqual({ round: rounds[1], match: rounds[1]!.matches[1] });
    expect(findMatch(rounds, 7)).toBeUndefined();
  });
});

describe("resultLock", () => {
  it("locks a match that's being played", () => {
    const tournament = scored({ schedule: { 0: { state: "live", board: 1 }, 1: { state: "waiting", board: 2 } } });
    expect(resultLock(tournament.rounds, match(tournament, 0))).toBe("live");
    expect(resultLock(tournament.rounds, match(tournament, 1))).toBeNull();
  });

  it("locks both matches whose winners are playing each other, and no others", () => {
    const tournament = scored({ results: [won, won, won, won, null, null, null], schedule: { 5: { state: "live", board: 1 } } });
    const locks = [0, 1, 2, 3, 4].map((index) => resultLock(tournament.rounds, match(tournament, index)));
    expect(locks).toEqual([null, null, "nextLive", "nextLive", null]);
  });

  it("locks the semi-finals while the final is being played, but not the quarter-finals", () => {
    const tournament = scored({ results: [won, won, won, won, won, won, null], schedule: { 6: { state: "live", board: 1 } } });
    const locks = [0, 3, 4, 5].map((index) => resultLock(tournament.rounds, match(tournament, index)));
    expect(locks).toEqual([null, null, "nextLive", "nextLive"]);
  });

  it("never locks the final for what comes after it", () => {
    const tournament = scored({ results: Array(7).fill(won) });
    expect(resultLock(tournament.rounds, match(tournament, 6))).toBeNull();
  });
});

describe("matchOnBoard", () => {
  it("finds the match waiting or being played on a board", () => {
    const tournament = scored({
      schedule: { 0: { state: "held" }, 1: { state: "live", board: 1 }, 2: { state: "waiting", board: 2 } },
    });
    expect([1, 2, 3].map((board) => matchOnBoard(tournament.rounds, board)?.index)).toEqual([1, 2, undefined]);
  });
});

describe("boardChoices", () => {
  const schedule = { 0: { state: "live", board: 1 }, 1: { state: "waiting", board: 2 } } as const;

  it("offers every open board without a live match, and says what's waiting there", () => {
    const tournament = scored({ schedule });
    expect(boardChoices(tournament, match(tournament, 2))).toEqual([
      { board: 2, waiting: match(tournament, 1) },
      { board: 3, waiting: null },
    ]);
  });

  it("leaves out the board it's already on", () => {
    const tournament = scored({ schedule });
    expect(boardChoices(tournament, match(tournament, 1)).map(({ board }) => board)).toEqual([3]);
  });

  it("has none to offer without boards", () => {
    const tournament = view(fakeTournament(), "sub-bob");
    expect(boardChoices(tournament, match(tournament, 0))).toEqual([]);
  });
});

describe("lastSeenText", () => {
  const NOW = new Date("2026-12-18T20:00:00.000Z");
  it.each([
    [0, "Seen just now"],
    [119, "Seen just now"],
    [120, "Seen 2 minutes ago"],
    [59 * 60 + 59, "Seen 59 minutes ago"],
    [60 * 60, "Seen 1 hour ago"],
    [2 * 60 * 60, "Seen 2 hours ago"],
    [24 * 60 * 60 - 1, "Seen 23 hours ago"],
    [24 * 60 * 60, "Not seen for over a day"],
    // A device whose clock, or ours, is a little out.
    [-30, "Seen just now"],
  ])("%i seconds: %s", (seconds, text) => {
    expect(lastSeenText(new Date(NOW.getTime() - seconds * 1000).toISOString(), NOW)).toBe(text);
  });
});

describe("readPairing", () => {
  it("reads the code, and refuses a response without one", () => {
    expect(readPairing({ pairing: "t.1.code", expiresAt: "2026-12-18T20:00:00.000Z" })).toBe("t.1.code");
    expect(() => readPairing({ pairing: "" })).toThrow();
    expect(() => readPairing({})).toThrow();
  });
});

describe("the winner's stats", () => {
  const run = (hasStats: boolean) => ({ matchIndex: 0, round: "Final", opponent: "Bob", legs: { won: 2, lost: 0 }, hasStats });
  const stats = {
    matchesCounted: 1,
    highestCheckout: 120,
    bestLeg: 13,
    oneHundredAndEightyCount: 1,
    oneHundredAndFortyCount: 2,
    oneHundredCount: 3,
    totalMatchScore: 1002,
    totalMatchDartsThrown: 33,
    firstNineScore: 800,
    firstNineDartsThrown: 27,
    dartsAtDouble: 4,
    doublesHit: 2,
  };
  const champion: Champion = { name: "Ann", legsWon: 4, legsLost: 1, run: [run(true), run(false)], stats };

  it("are read with or without scoring, and with a walkover", () => {
    expect(readChampion(champion)).toEqual(champion);
    const drawOnly = { ...champion, run: [{ ...run(false), legs: null }], stats: null };
    expect(readChampion(drawOnly)).toEqual(drawOnly);
    // A group match can be lost (group-tournaments, D25).
    const lost = { ...champion, run: [{ ...run(true), isLost: true, totals: { score: 1002, darts: 33 } }] };
    expect(readChampion(lost)).toEqual(lost);
    expect(() => readChampion({ ...champion, stats: { ...stats, bestLeg: undefined } })).toThrow();
  });

  it("say which matches the scoring is from, unless it's all of them", () => {
    expect(statsCoverage(champion)).toBe("From 1 of 2 matches");
    expect(statsCoverage({ ...champion, run: [run(true)] })).toBeNull();
    expect(statsCoverage({ ...champion, stats: null })).toBe("Scoring stats are only recorded for matches scored in Dartsy.");
  });
});
