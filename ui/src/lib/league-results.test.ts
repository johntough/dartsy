import { describe, expect, it } from "vitest";
import type { MatchResult, PlayedDivision } from "@/lib/league";
import {
  addEntry,
  draftFrom,
  entryCount,
  playerProblem,
  removeEntry,
  scoreProblem,
  suggestPlayers,
  toResult,
  typedGames,
  valueProblem,
} from "@/lib/league-results";

const RESULT: MatchResult = {
  score: { home: 7, away: 4 },
  oneEighties: [{ teamId: "t1", player: "Ann", count: 2 }],
  checkouts: [{ teamId: "t2", player: "Bo", score: 121 }],
  bestLegs: [{ teamId: "t1", player: "Cy", darts: 15 }],
};

describe("a result being entered", () => {
  it("starts at 0-0, or as it was stored, and is sent as it's stored", () => {
    expect(toResult(draftFrom(undefined))).toEqual({ score: { home: 0, away: 0 }, oneEighties: [], checkouts: [], bestLegs: [] });
    expect(toResult(draftFrom(RESULT))).toEqual(RESULT);
    expect(entryCount(draftFrom(RESULT))).toBe(3);
  });

  it("has entries added and removed, one at a time", () => {
    const added = addEntry(draftFrom(RESULT), "oneEighties", { teamId: "t1", player: " Dee ", value: 1 });
    expect(added.stats.oneEighties.map(({ player }) => player)).toEqual(["Ann", "Dee"]);
    expect(entryCount(added)).toBe(4);
    const removed = removeEntry(added, "oneEighties", 0);
    expect(removed.stats.oneEighties.map(({ player }) => player)).toEqual(["Dee"]);
    expect(removed.stats.checkouts).toHaveLength(1);
  });
});

describe("scoreProblem", () => {
  it.each([
    [7, 3, 12],
    [8, 4, 12],
    [6, 6, 12],
    [0, 7, 12],
    [6, 5, 11],
    [1, 0, 1],
    [1, 1, 2],
  ])("takes %i-%i in a best of %i", (home, away, bestOf) => {
    expect(scoreProblem({ home, away }, bestOf)).toBeNull();
  });

  it.each([
    [0, 0, 12, "A win takes 7 games. A draw is 6–6."],
    [6, 5, 12, "A win takes 7 games. A draw is 6–6."],
    [5, 6, 12, "A win takes 7 games. A draw is 6–6."],
    [5, 5, 11, "A win takes 6 games."],
    [7, 6, 12, "That's 13 games, and a match is the best of 12."],
  ])("refuses %i-%i in a best of %i", (home, away, bestOf, problem) => {
    expect(scoreProblem({ home, away }, bestOf)).toBe(problem);
  });
});

it("reads typed games: digits, of which the last two count", () => {
  expect(["", "07", "7", "x1y2", "123"].map(typedGames)).toEqual([0, 7, 7, 12, 23]);
});

describe("valueProblem", () => {
  it("has limits for each kind", () => {
    const allowed = (kind: Parameters<typeof valueProblem>[0], values: number[]) => values.map((value) => valueProblem(kind, value) === null);
    expect(allowed("oneEighties", [0, 1, 50, 51])).toEqual([false, true, true, false]);
    expect(allowed("checkouts", [1, 2, 158, 159, 160, 170, 171])).toEqual([false, true, true, false, true, true, false]);
    expect(allowed("bestLegs", [5, 6, 99, 100, 9.5])).toEqual([false, true, true, false, false]);
    // Only a checkout can be one of those.
    expect(valueProblem("checkouts", 169)).toBe("169 can't be checked out");
    expect(valueProblem("checkouts", 1)).toBe("Enter a checkout, from 2 to 170");
  });
});

it("says why a player can't have a name", () => {
  expect(playerProblem(" ")).toBe("Enter a name");
  expect(playerProblem(` ${"a".repeat(24)} `)).toBeNull();
  expect(playerProblem("a".repeat(25))).toBe("Names can be at most 24 characters");
  expect(playerProblem("a\u200bb")).toBe("Names can't contain special characters");
});

describe("suggestPlayers", () => {
  const named = (names: string[], teamId = "t1") => names.map((player) => ({ teamId, player, count: 1 }));
  const division = (oneEighties: MatchResult["oneEighties"]) => ({ results: [{ ...RESULT, oneEighties }] }) as unknown as PlayedDivision;
  const empty = draftFrom(undefined);

  it("has the team's own, from every list and this result, each once", () => {
    const draft = addEntry(empty, "bestLegs", { teamId: "t1", player: "Eve", value: 12 });
    expect(suggestPlayers(division(named(["Dave S", "dave s", "Ann"])), draft, "t1", "")).toEqual(["Ann", "Cy", "Dave S", "Eve"]);
    expect(suggestPlayers(division([]), empty, "t2", "")).toEqual(["Bo"]);
  });

  it("matches what's typed anywhere in the name, those starting with it first", () => {
    const from = division(named(["Abi Dale", "Zed", "Dave S", "Dan"]));
    expect(suggestPlayers(from, empty, "t1", " DA")).toEqual(["Dan", "Dave S", "Abi Dale"]);
    expect(suggestPlayers(from, empty, "t1", "x")).toEqual([]);
  });

  it("stops once it's one of them, but offers the usual capitals", () => {
    const from = division(named(["Dave S", "Dave Smith"]));
    expect(suggestPlayers(from, empty, "t1", "Dave S ")).toEqual([]);
    expect(suggestPlayers(from, empty, "t1", "dave s")).toEqual(["Dave S", "Dave Smith"]);
  });

  it("has at most six", () => {
    expect(suggestPlayers(division(named(["A", "B", "D", "E", "F", "G", "H"])), empty, "t1", "")).toEqual(["A", "B", "Cy", "D", "E", "F"]);
  });
});
