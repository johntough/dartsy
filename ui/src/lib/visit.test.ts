import { describe, expect, it } from "vitest";
import { botLevelOf, botName, botSubject } from "@/lib/bot";
import type { Leg, MatchData, UserMatchState } from "@/lib/types";
import {
  applyVisit,
  checkoutDartCounts,
  hasMatchBegun,
  hasWonMatch,
  judgeEntry,
  threeDartAverage,
  withFirstThrower,
} from "@/lib/visit";

function player(subject: string, change: Partial<UserMatchState> = {}): UserMatchState {
  return {
    subject,
    name: subject,
    location: "GB",
    highestCheckout: 0,
    bestLeg: null,
    oneHundredAndEightyCount: 0,
    oneHundredAndFortyCount: 0,
    oneHundredCount: 0,
    legsWon: 0,
    totalMatchScore: 0,
    totalMatchDartsThrown: 0,
    firstNineScore: 0,
    firstNineDartsThrown: 0,
    dartsAtDouble: 0,
    doublesHit: 0,
    scores: [],
    ...change,
  };
}

const match = (change: Partial<MatchData> = {}): MatchData => ({
  matchId: "m",
  matchStatus: "IN_PROGRESS",
  gameMode: "LOCAL",
  initialStartingScore: 501,
  totalLegs: 3,
  currentLegStarterPlayerSubject: "user1_subject",
  currentTurnPlayerSubject: "user1_subject",
  initiatorUserMatchState: player("me"),
  challengedUserMatchState: player("bot:5"),
  legs: [],
  ...change,
});

const visit = (roundScore: number, roundIndex: number, userSubject = "me", dartsAtDouble = 0) =>
  ({ roundScore, roundIndex, winningScore: false, userSubject, dartsAtDouble });

describe("applyVisit", () => {
  it("records a scoring visit and passes the throw", () => {
    const after = applyVisit(match(), "player1", { kind: "score", score: 140, dartsAtDouble: 0 });
    expect(after.initiatorUserMatchState).toMatchObject({
      totalMatchDartsThrown: 3,
      totalMatchScore: 140,
      oneHundredAndFortyCount: 1,
      scores: [visit(140, 1)],
    });
    expect(after.currentTurnPlayerSubject).toBe("user2_subject");
  });

  it("counts each band once: 100+, 140+, 180", () => {
    let m = match();
    for (const score of [99, 100, 139, 140, 179, 180]) m = applyVisit(m, "player1", { kind: "score", score, dartsAtDouble: 0 });
    expect(m.initiatorUserMatchState).toMatchObject({ oneHundredCount: 2, oneHundredAndFortyCount: 2, oneHundredAndEightyCount: 1 });
  });

  it("scores a bust as 0, three darts, and counts it in no band", () => {
    const after = applyVisit(match({ currentTurnPlayerSubject: "user2_subject" }), "player2", { kind: "bust", dartsAtDouble: 0 });
    expect(after.challengedUserMatchState).toMatchObject({
      totalMatchDartsThrown: 3,
      totalMatchScore: 0,
      oneHundredCount: 0,
      oneHundredAndFortyCount: 0,
      oneHundredAndEightyCount: 0,
      scores: [visit(0, 1, "bot:5")],
    });
    expect(after.currentTurnPlayerSubject).toBe("user1_subject");
  });

  it("wins the leg on a checkout, counting its darts, best leg, highest checkout and band", () => {
    const before = match({
      currentLegStarterPlayerSubject: "user1_subject",
      initiatorUserMatchState: player("me", {
        totalMatchDartsThrown: 6,
        totalMatchScore: 331,
        oneHundredAndEightyCount: 1,
        oneHundredAndFortyCount: 1,
        bestLeg: 15,
        highestCheckout: 40,
        scores: [visit(180, 1), visit(151, 2)],
      }),
    });
    const after = applyVisit(before, "player1", { kind: "checkout", score: 170, darts: 3, dartsAtDouble: 1 });
    expect(after.initiatorUserMatchState).toMatchObject({
      legsWon: 1,
      totalMatchDartsThrown: 9,
      totalMatchScore: 501,
      oneHundredAndEightyCount: 1,
      oneHundredAndFortyCount: 2,
      bestLeg: 9,
      highestCheckout: 170,
    });
    expect(after.initiatorUserMatchState.scores[2]).toEqual({
      roundScore: 170, roundIndex: 3, winningScore: true, userSubject: "user1_subject", dartsAtDouble: 1,
    });
    // The other player throws first in the next leg.
    expect(after.currentLegStarterPlayerSubject).toBe("user2_subject");
    expect(after.currentTurnPlayerSubject).toBe("user2_subject");
  });

  it("keeps a better best leg and a higher checkout", () => {
    const before = match({
      challengedUserMatchState: player("bot:5", {
        bestLeg: 12,
        highestCheckout: 120,
        scores: [1, 2, 3, 4].map((i) => visit(100, i, "bot:5")),
      }),
    });
    // 13 darts this leg: worse than 12.
    const after = applyVisit(before, "player2", { kind: "checkout", score: 32, darts: 1, dartsAtDouble: 1 });
    expect(after.challengedUserMatchState).toMatchObject({ bestLeg: 12, highestCheckout: 120, totalMatchDartsThrown: 1 });
  });

  describe("first 9", () => {
    it("counts a leg's first three visits, and not the fourth", () => {
      let m = match();
      for (const score of [60, 100, 140, 180]) m = applyVisit(m, "player1", { kind: "score", score, dartsAtDouble: 0 });
      expect(m.initiatorUserMatchState).toMatchObject({ firstNineScore: 300, firstNineDartsThrown: 9 });
    });

    it("counts a bust as three darts scoring 0", () => {
      const after = applyVisit(match(), "player2", { kind: "bust", dartsAtDouble: 0 });
      expect(after.challengedUserMatchState).toMatchObject({ firstNineScore: 0, firstNineDartsThrown: 3 });
    });

    it("counts only the darts a checkout in the first three visits used", () => {
      const before = match({
        initialStartingScore: 101,
        initiatorUserMatchState: player("me", { firstNineScore: 60, firstNineDartsThrown: 3, scores: [visit(60, 1)] }),
      });
      const after = applyVisit(before, "player1", { kind: "checkout", score: 41, darts: 2, dartsAtDouble: 1 });
      expect(after.initiatorUserMatchState).toMatchObject({ firstNineScore: 101, firstNineDartsThrown: 5 });
    });

    it("adds each leg's first three visits to the match's", () => {
      // A leg already played: its first 9 counted, its visits cleared.
      const before = match({ initiatorUserMatchState: player("me", { firstNineScore: 300, firstNineDartsThrown: 9 }) });
      const after = applyVisit(before, "player1", { kind: "score", score: 45, dartsAtDouble: 0 });
      expect(after.initiatorUserMatchState).toMatchObject({ firstNineScore: 345, firstNineDartsThrown: 12 });
    });

    it("leaves it alone for a checkout after the first three visits", () => {
      const before = match({
        initiatorUserMatchState: player("me", {
          firstNineScore: 300,
          firstNineDartsThrown: 9,
          scores: [visit(60, 1), visit(100, 2), visit(140, 3)],
        }),
      });
      const after = applyVisit(before, "player1", { kind: "checkout", score: 100, darts: 2, dartsAtDouble: 1 });
      expect(after.initiatorUserMatchState).toMatchObject({ firstNineScore: 300, firstNineDartsThrown: 9 });
    });
  });

  it("changes only the darts, total and history for a visit under 100", () => {
    const before = match();

    const after = applyVisit(before, "player1", { kind: "score", score: 99, dartsAtDouble: 0 });

    expect(after.initiatorUserMatchState).toEqual({
      ...before.initiatorUserMatchState,
      totalMatchDartsThrown: 3,
      totalMatchScore: 99,
      firstNineDartsThrown: 3,
      firstNineScore: 99,
      scores: [visit(99, 1)],
    });
  });

  it("gives player 1 the throw in the next leg when player 2 started this one", () => {
    const before = match({ currentLegStarterPlayerSubject: "user2_subject", currentTurnPlayerSubject: "user2_subject" });

    const after = applyVisit(before, "player2", { kind: "checkout", score: 501, darts: 3, dartsAtDouble: 1 });

    expect(after.currentLegStarterPlayerSubject).toBe("user1_subject");
    expect(after.currentTurnPlayerSubject).toBe("user1_subject");
  });

  it("doesn't change the match it was given", () => {
    const before = match();
    const copy = structuredClone(before);
    applyVisit(before, "player1", { kind: "checkout", score: 501, darts: 3, dartsAtDouble: 1 });
    expect(before).toEqual(copy);
  });

  describe("darts at a double", () => {
    it("adds a visit's darts at a double to the total and keeps them on the visit, for a score and a bust", () => {
      let m = match({ initiatorUserMatchState: player("me", { dartsAtDouble: 4 }) });
      m = applyVisit(m, "player1", { kind: "score", score: 20, dartsAtDouble: 2 });
      m = applyVisit(m, "player2", { kind: "score", score: 60, dartsAtDouble: 0 });
      m = applyVisit(m, "player1", { kind: "bust", dartsAtDouble: 3 });
      expect(m.initiatorUserMatchState).toMatchObject({ dartsAtDouble: 9, doublesHit: 0 });
      expect(m.initiatorUserMatchState.scores.map((v) => v.dartsAtDouble)).toEqual([2, 3]);
    });

    it("counts a checkout as a double hit, with its darts at a double", () => {
      const before = match({ initiatorUserMatchState: player("me", { dartsAtDouble: 5, doublesHit: 1, legsWon: 1 }) });
      const after = applyVisit(before, "player1", { kind: "checkout", score: 501, darts: 3, dartsAtDouble: 2 });
      expect(after.initiatorUserMatchState).toMatchObject({ dartsAtDouble: 7, doublesHit: 2, legsWon: 2 });
      expect(after.challengedUserMatchState).toMatchObject({ dartsAtDouble: 0, doublesHit: 0 });
    });

    it("records each player's darts at a double in the leg, from its visits", () => {
      let m = match({ initialStartingScore: 101, legs: [] });
      m = applyVisit(m, "player1", { kind: "score", score: 61, dartsAtDouble: 0 });
      m = applyVisit(m, "player2", { kind: "score", score: 81, dartsAtDouble: 0 });
      m = applyVisit(m, "player1", { kind: "score", score: 0, dartsAtDouble: 3 });
      m = applyVisit(m, "player2", { kind: "score", score: 10, dartsAtDouble: 2 });
      m = applyVisit(m, "player1", { kind: "checkout", score: 40, darts: 2, dartsAtDouble: 2 });
      expect(m.legs.at(-1)?.dartsAtDouble).toEqual({ initiator: 5, challenged: 2 });
    });
  });

  describe("recording the leg for the match history", () => {
    const leg1: Leg = { starter: "challenged", winner: "challenged", checkoutDarts: 1, initiator: [60], challenged: [501] };

    it("records the finished leg on a checkout, after the legs before it: starter, winner, darts and every visit", () => {
      let during = match({ legs: [leg1] });
      during = applyVisit(during, "player1", { kind: "score", score: 180, dartsAtDouble: 0 });
      during = applyVisit(during, "player2", { kind: "bust", dartsAtDouble: 0 });
      during = applyVisit(during, "player1", { kind: "score", score: 180, dartsAtDouble: 0 });
      during = applyVisit(during, "player2", { kind: "score", score: 85, dartsAtDouble: 0 });
      expect(during.legs).toEqual([leg1]);

      const after = applyVisit(during, "player1", { kind: "checkout", score: 141, darts: 2, dartsAtDouble: 1 });

      expect(after.legs).toEqual([
        leg1,
        {
          starter: "initiator",
          winner: "initiator",
          checkoutDarts: 2,
          initiator: [180, 180, 141],
          challenged: [0, 85],
          dartsAtDouble: { initiator: 1, challenged: 0 },
        },
      ]);
    });

    it("records who threw first, and who won, from either side", () => {
      const before = match({
        currentLegStarterPlayerSubject: "user2_subject",
        currentTurnPlayerSubject: "user1_subject",
        challengedUserMatchState: player("bot:5", { scores: [visit(100, 1, "bot:5")] }),
      });

      const bobStarted = applyVisit(before, "player1", { kind: "checkout", score: 501, darts: 3, dartsAtDouble: 1 });
      const bobWon = applyVisit(match({ currentLegStarterPlayerSubject: "user1_subject" }), "player2", {
        kind: "checkout",
        score: 501,
        darts: 1,
        dartsAtDouble: 1,
      });

      const noDoubles = { initiator: 1, challenged: 0 };
      expect(bobStarted.legs).toEqual([{ starter: "challenged", winner: "initiator", checkoutDarts: 3, initiator: [501], challenged: [100], dartsAtDouble: noDoubles }]);
      expect(bobWon.legs).toEqual([
        { starter: "initiator", winner: "challenged", checkoutDarts: 1, initiator: [], challenged: [501], dartsAtDouble: { initiator: 0, challenged: 1 } },
      ]);
    });
  });
});

describe("choosing who throws first", () => {
  it("hasn't begun until a visit is thrown, by either player, or a leg is won", () => {
    expect(hasMatchBegun(match())).toBe(false);
    expect(hasMatchBegun(match({ initiatorUserMatchState: player("me", { scores: [visit(60, 1)] }) }))).toBe(true);
    expect(hasMatchBegun(match({ challengedUserMatchState: player("bot:5", { scores: [visit(60, 1, "bot:5")] }) }))).toBe(true);
    // A won leg's visits are cleared for the next leg.
    expect(hasMatchBegun(match({ initiatorUserMatchState: player("me", { legsWon: 1 }) }))).toBe(true);
    expect(hasMatchBegun(match({ challengedUserMatchState: player("bot:5", { legsWon: 1 }) }))).toBe(true);
  });

  it("makes either player throw first, and the leg's starter, before the match begins", () => {
    const second = withFirstThrower(match(), "player2");
    expect(second).toEqual(match({ currentLegStarterPlayerSubject: "user2_subject", currentTurnPlayerSubject: "user2_subject" }));
    expect(withFirstThrower(second, "player1")).toEqual(match());
  });

  it("changes nothing once the match has begun", () => {
    const begun = applyVisit(match(), "player1", { kind: "score", score: 60, dartsAtDouble: 0 });
    expect(withFirstThrower(begun, "player2")).toBe(begun);
  });
});

describe("hasWonMatch", () => {
  it("needs more than half the legs", () => {
    const m = (legsWon: number, totalLegs: number) =>
      match({ totalLegs, initiatorUserMatchState: player("me", { legsWon }) });
    expect(hasWonMatch(m(1, 1), "player1")).toBe(true);
    expect(hasWonMatch(m(1, 3), "player1")).toBe(false);
    expect(hasWonMatch(m(2, 3), "player1")).toBe(true);
    expect(hasWonMatch(m(2, 5), "player1")).toBe(false);
  });
});

describe("bot subjects", () => {
  it("round-trips a level and ignores anything else", () => {
    expect(botLevelOf(botSubject(7))).toBe(7);
    expect(botName(7)).toBe("Bot (Level 7)");
    for (const subject of ["user2_subject", "bot:0", "bot:11", "bot:x", "bot:", null, undefined, ""]) {
      expect(botLevelOf(subject)).toBeUndefined();
    }
  });
});

describe("judgeEntry", () => {
  const BOGEYS = [159, 162, 163, 165, 166, 168, 169];

  it("scores a visit that leaves 2 or more", () => {
    expect(judgeEntry(501, 180)).toBe("score");
    expect(judgeEntry(42, 40)).toBe("score");
    expect(judgeEntry(40, 0)).toBe("score");
  });

  it("busts below 0 and on 1", () => {
    expect(judgeEntry(40, 41)).toBe("bust");
    expect(judgeEntry(40, 39)).toBe("bust");
  });

  it("checks out from every score that can be finished in one visit, and nothing else", () => {
    for (let left = 2; left <= 180; left++) {
      const finishable = left <= 170 && !BOGEYS.includes(left);
      expect(judgeEntry(left, left), `from ${left}`).toBe(finishable ? "checkout" : "no-checkout");
    }
  });
});

describe("checkoutDartCounts", () => {
  it.each([
    [2, [1, 2, 3]],
    [40, [1, 2, 3]],
    [50, [1, 2, 3]], // the bull is a double
    [3, [2, 3]],
    [41, [2, 3]],
    [100, [2, 3]],
    [110, [2, 3]], // T20, bull
    [99, [3]],
    [105, [3]],
    [108, [3]],
    [170, [3]],
    [169, []],
    [171, []],
  ])("from %i: %j", (score, darts) => {
    expect(checkoutDartCounts(score)).toEqual(darts);
  });
});

describe("threeDartAverage", () => {
  it("is the score per three darts, and 0 before any dart", () => {
    expect(threeDartAverage(501, 9)).toBe(167);
    expect(threeDartAverage(100, 2)).toBe(150);
    expect(threeDartAverage(0, 0)).toBe(0);
  });
});
