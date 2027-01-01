import { describe, expect, it } from "vitest";
import { newMatch } from "@/lib/match-requests";
import { readBobs27HistoryPage, readCricketHistoryPage, readFinish121HistoryPage, readLifetimeStats, readMatch, readProfile, readRoundTheBoardHistoryPage } from "@/lib/match-responses";

/*
 * Reading match-engine's responses. match-responses.contract.test.ts reads the real handler's responses; this runs
 * without match-engine (for the mutation tests).
 */

describe("readMatch", () => {
  it("reads a match, and refuses anything else", () => {
    const match = newMatch("m1", { idpSubject: "a", name: "A", location: "GB" }, {
      initialScore: 501,
      legs: 3,
      player2Name: "B",
      player2Subject: "user2_subject",
    });

    expect(readMatch(JSON.parse(JSON.stringify(match)))).toEqual(match);
    expect(() => readMatch({ matchId: "m1" })).toThrow();
  });
});

describe("readProfile", () => {
  const user = { idpSubject: "sub-alice", name: "Alice", email: "alice@example.com", location: "GB", tournamentEmails: false };

  it("keeps the fields the UI uses, and drops the rest", () => {
    expect(readProfile({ ...user, lifetimeStats: {}, createdAt: "2026-01-01" })).toEqual(user);
  });

  it("passes on a new user's missing name, email and location as null", () => {
    expect(readProfile({ idpSubject: "sub-alice", name: null, email: null, location: null })).toEqual({
      idpSubject: "sub-alice",
      name: null,
      email: null,
      location: null,
      // From a server that doesn't say: they're on unless turned off.
      tournamentEmails: true,
    });
  });

  it.each([
    ["no subject", { ...user, idpSubject: "" }],
    ["a missing field", { idpSubject: "sub-alice", name: "Alice", email: "alice@example.com" }],
  ])("refuses %s", (_, json) => {
    expect(() => readProfile(json)).toThrow();
  });
});

describe("readLifetimeStats", () => {
  const stats = {
    gamesPlayed: 4,
    gamesWon: 3,
    highestCheckout: 121,
    bestLeg: 15,
    oneHundredPlusScores: 10,
    oneHundredFortyPlusScores: 4,
    oneHundredEightyScores: 1,
    numberOfDartsThrown: 90,
    totalScore: 1500,
    firstNineScore: 540,
    firstNineDartsThrown: 27,
    dartsAtDouble: 9,
    doublesHit: 3,
  };

  it("works out the win percentage, three-dart average and first 9 average", () => {
    expect(readLifetimeStats(stats)).toEqual({ ...stats, winPercentage: 75, lifetimeAverage: 50, firstNineAverage: 60 });
  });

  it("reads checkout % totals from a match-engine before them as 0", () => {
    const before: Partial<typeof stats> = { ...stats };
    delete before.dartsAtDouble;
    delete before.doublesHit;
    expect(readLifetimeStats(before)).toMatchObject({ dartsAtDouble: 0, doublesHit: 0 });
  });

  it("has a first 9 average of 0 before any first 9 darts", () => {
    expect(readLifetimeStats({ ...stats, firstNineScore: 0, firstNineDartsThrown: 0 }).firstNineAverage).toBe(0);
  });

  it("has a win percentage of 0 before any game", () => {
    expect(readLifetimeStats({ ...stats, gamesPlayed: 0, gamesWon: 0 }).winPercentage).toBe(0);
  });

  it("refuses stats with a field missing", () => {
    const missing: Partial<typeof stats> = { ...stats };
    delete missing.gamesWon;
    expect(() => readLifetimeStats(missing)).toThrow();
  });
});

describe("readRoundTheBoardHistoryPage", () => {
  const game = { gameId: "g1", completedAt: "2026-12-11T12:00:00.000Z", totalDarts: 81, dartsPerDouble: Array(20).fill(4) };

  it("reads a page of games, dropping fields the UI doesn't use", () => {
    expect(
      readRoundTheBoardHistoryPage({ games: [{ ...game, version: 1 }], nextCursor: "next", bestTotalDarts: 64 }),
    ).toEqual({ games: [game], nextCursor: "next", bestTotalDarts: 64 });
    expect(readRoundTheBoardHistoryPage({ games: [], nextCursor: null, bestTotalDarts: null })).toEqual({
      games: [],
      nextCursor: null,
      bestTotalDarts: null,
    });
  });

  it.each<[string, unknown]>([
    ["no cursor", { games: [game], bestTotalDarts: 81 }],
    ["no games", { nextCursor: null, bestTotalDarts: 81 }],
    ["no personal best", { games: [game], nextCursor: null }],
    ["19 doubles", { games: [{ ...game, dartsPerDouble: Array(19).fill(4) }], nextCursor: null, bestTotalDarts: 81 }],
    ["no total", { games: [{ ...game, totalDarts: undefined }], nextCursor: null, bestTotalDarts: 81 }],
    ["an empty game ID", { games: [{ ...game, gameId: "" }], nextCursor: null, bestTotalDarts: 81 }],
    ["an empty completion time", { games: [{ ...game, completedAt: "" }], nextCursor: null, bestTotalDarts: 81 }],
  ])("refuses a page with %s", (_, json) => {
    expect(() => readRoundTheBoardHistoryPage(json)).toThrow();
  });
});

describe("readBobs27HistoryPage", () => {
  const game = { gameId: "g1", completedAt: "2026-12-20T12:00:00.000Z", score: -3, hitsPerDouble: [0, 0, 0, 0, 0] };

  it("reads a page of games, dropping fields the UI doesn't use", () => {
    expect(readBobs27HistoryPage({ games: [{ ...game, version: 1 }], nextCursor: "next", bestScore: 187 })).toEqual({
      games: [game],
      nextCursor: "next",
      bestScore: 187,
    });
    const full = { ...game, score: 497, hitsPerDouble: Array(21).fill(1) };
    expect(readBobs27HistoryPage({ games: [full], nextCursor: null, bestScore: null }).games).toEqual([full]);
  });

  it.each<[string, unknown]>([
    ["no cursor", { games: [game], bestScore: 1 }],
    ["no games", { nextCursor: null, bestScore: 1 }],
    ["no personal best", { games: [game], nextCursor: null }],
    ["a game with no rounds", { games: [{ ...game, hitsPerDouble: [] }], nextCursor: null, bestScore: 1 }],
    ["22 rounds", { games: [{ ...game, hitsPerDouble: Array(22).fill(1) }], nextCursor: null, bestScore: 1 }],
    ["no score", { games: [{ ...game, score: undefined }], nextCursor: null, bestScore: 1 }],
    ["an empty game ID", { games: [{ ...game, gameId: "" }], nextCursor: null, bestScore: 1 }],
    ["an empty completion time", { games: [{ ...game, completedAt: "" }], nextCursor: null, bestScore: 1 }],
  ])("refuses a page with %s", (_, json) => {
    expect(() => readBobs27HistoryPage(json)).toThrow();
  });
});

describe("readFinish121HistoryPage", () => {
  const game = { gameId: "g1", completedAt: "2026-12-20T12:00:00.000Z", highestCheckout: 121, attemptsToHighest: 2, attempts: [0, 6] };
  const best = { checkout: 130, attempts: 24 };

  it("reads a page of games, with or without a checkout, dropping fields the UI doesn't use", () => {
    const none = { ...game, highestCheckout: null, attemptsToHighest: null, attempts: [0] };
    expect(readFinish121HistoryPage({ games: [{ ...game, version: 1 }, none], nextCursor: "next", best })).toEqual({
      games: [game, none],
      nextCursor: "next",
      best,
    });
    expect(readFinish121HistoryPage({ games: [none], nextCursor: null, best: null }).best).toBeNull();
  });

  it.each<[string, unknown]>([
    ["no cursor", { games: [game], best }],
    ["no games", { nextCursor: null, best }],
    ["no personal best", { games: [game], nextCursor: null }],
    ["a personal best with no attempts", { games: [game], nextCursor: null, best: { checkout: 130 } }],
    ["a personal best with no checkout", { games: [game], nextCursor: null, best: { attempts: 24 } }],
    ["a game with no attempts", { games: [{ ...game, attempts: [] }], nextCursor: null, best }],
    ["no highest checkout", { games: [{ ...game, highestCheckout: undefined }], nextCursor: null, best }],
    ["no attempts to it", { games: [{ ...game, attemptsToHighest: undefined }], nextCursor: null, best }],
    ["an empty game ID", { games: [{ ...game, gameId: "" }], nextCursor: null, best }],
    ["an empty completion time", { games: [{ ...game, completedAt: "" }], nextCursor: null, best }],
  ])("refuses a page with %s", (_, json) => {
    expect(() => readFinish121HistoryPage(json)).toThrow();
  });
});

describe("readCricketHistoryPage", () => {
  const game = {
    gameId: "g1",
    completedAt: "2026-12-21T12:00:00.000Z",
    botLevel: 3,
    firstThrower: "bot",
    won: false,
    darts: 3,
    marks: 3,
    points: 0,
    botPoints: 0,
    visits: [["T20", "T19", "T18"], ["T20", "M", "M"], ["T17", "T16", "T15"]],
  };

  it("reads a page of games, either side throwing first, dropping fields the UI doesn't use", () => {
    const playerFirst = { ...game, gameId: "g2", firstThrower: "player", won: true };
    expect(readCricketHistoryPage({ games: [{ ...game, version: 1 }, playerFirst], nextCursor: "next", best: 788 })).toEqual({
      games: [game, playerFirst],
      nextCursor: "next",
      best: 788,
    });
    expect(readCricketHistoryPage({ games: [game], nextCursor: null, best: null }).best).toBeNull();
  });

  it.each<[string, unknown]>([
    ["no cursor", { games: [game], best: 788 }],
    ["no games", { nextCursor: null, best: 788 }],
    ["no personal best", { games: [game], nextCursor: null }],
    ["a game with no visits", { games: [{ ...game, visits: [] }], nextCursor: null, best: null }],
    ["a game thrown first by neither", { games: [{ ...game, firstThrower: "both" }], nextCursor: null, best: null }],
    ["no result", { games: [{ ...game, won: undefined }], nextCursor: null, best: null }],
    ["an empty game ID", { games: [{ ...game, gameId: "" }], nextCursor: null, best: null }],
    ["an empty completion time", { games: [{ ...game, completedAt: "" }], nextCursor: null, best: null }],
  ])("refuses a page with %s", (_, json) => {
    expect(() => readCricketHistoryPage(json)).toThrow();
  });
});
