import { describe, expect, it } from "vitest";
import { editVisit } from "@/lib/score-edit";
import type { MatchData, UserMatchState } from "@/lib/types";

const visits = (...scores: number[]) =>
  scores.map((roundScore, i) => ({ roundScore, roundIndex: i + 1, winningScore: false, userSubject: "user1_subject", dartsAtDouble: 0 }));

/** A player who has thrown `scores` this leg, with the given darts at a double on each visit (and in the total). */
function withDoubles(state: UserMatchState, atDouble: number[]): UserMatchState {
  return {
    ...state,
    scores: state.scores.map((visit, i) => ({ ...visit, dartsAtDouble: atDouble[i] ?? 0 })),
    dartsAtDouble: state.dartsAtDouble + atDouble.reduce((a, b) => a + b, 0),
  };
}

function player(scores: number[], change: Partial<UserMatchState> = {}): UserMatchState {
  return {
    subject: "s",
    name: "n",
    location: "GB",
    highestCheckout: 0,
    bestLeg: null,
    oneHundredAndEightyCount: 0,
    oneHundredAndFortyCount: 0,
    oneHundredCount: 0,
    legsWon: 0,
    totalMatchScore: scores.reduce((a, b) => a + b, 0),
    totalMatchDartsThrown: scores.length * 3,
    firstNineScore: scores.slice(0, 3).reduce((a, b) => a + b, 0),
    firstNineDartsThrown: Math.min(scores.length, 3) * 3,
    dartsAtDouble: 0,
    doublesHit: 0,
    scores: visits(...scores),
    ...change,
  };
}

function match(p1: UserMatchState, p2: UserMatchState = player([])): MatchData {
  return {
    matchId: "m",
    matchStatus: "IN_PROGRESS",
    gameMode: "LOCAL",
    initialStartingScore: 501,
    totalLegs: 3,
    currentLegStarterPlayerSubject: "user1_subject",
    currentTurnPlayerSubject: "user2_subject",
    initiatorUserMatchState: p1,
    challengedUserMatchState: p2,
    legs: [],
  };
}

describe("editVisit", () => {
  it("replaces the visit and adjusts the match total, leaving darts thrown alone", () => {
    const result = editVisit(match(player([60, 45, 100], { oneHundredCount: 1 })), "player1", 1, 85);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const p1 = result.match.initiatorUserMatchState;
    expect(p1.scores.map(s => s.roundScore)).toEqual([60, 85, 100]);
    expect(p1.scores[1].roundIndex).toBe(2);
    expect(p1.totalMatchScore).toBe(245);
    expect(p1.totalMatchDartsThrown).toBe(9);
  });

  it("moves the visit between the 100+, 140+ and 180 counts", () => {
    const start = match(player([100, 140, 26], { oneHundredCount: 1, oneHundredAndFortyCount: 1 }));

    const first = editVisit(start, "player1", 0, 180);
    if (!first.ok) throw new Error("refused");
    expect(first.match.initiatorUserMatchState).toMatchObject({ oneHundredCount: 0, oneHundredAndFortyCount: 1, oneHundredAndEightyCount: 1 });

    const second = editVisit(first.match, "player1", 1, 41);
    if (!second.ok) throw new Error("refused");
    expect(second.match.initiatorUserMatchState).toMatchObject({ oneHundredCount: 0, oneHundredAndFortyCount: 0, oneHundredAndEightyCount: 1 });
  });

  it("only changes the given player, and doesn't change the match it was given", () => {
    const start = match(player([60]), player([45]));

    const result = editVisit(start, "player2", 0, 100);

    if (!result.ok) throw new Error("refused");
    expect(result.match.challengedUserMatchState.scores[0].roundScore).toBe(100);
    expect(result.match.initiatorUserMatchState).toBe(start.initiatorUserMatchState);
    expect(start.challengedUserMatchState.scores[0].roundScore).toBe(45);
  });

  it("refuses a score that would leave the player on 0 before the visit being corrected", () => {
    // 120 + 180 + 141 = 441, 60 left; making the first visit 180 reaches 0 with the third, which was a score, not a checkout.
    expect(editVisit(match(player([120, 180, 141])), "player1", 0, 180)).toEqual({ ok: false, reason: "impossible", left: 0, darts: 9 });
  });

  it("turns the player's last visit into a checkout, rewinding the leg to before it", () => {
    // 501: 180 + 180 + 31 = 391, 110 left; 100 was entered for the 110 that finished. Player 2 (who started) threw after.
    const p1 = player([180, 180, 31, 100], { oneHundredAndEightyCount: 2, oneHundredCount: 1 });
    const p2 = player([60, 60, 60, 45, 26]);
    const start = { ...match(p1, p2), currentLegStarterPlayerSubject: "user2_subject", currentTurnPlayerSubject: "user1_subject" };

    const result = editVisit(start, "player1", 3, 110);

    if (!result.ok || !("checkout" in result)) throw new Error("not a checkout");
    expect(result.checkout).toBe(110);
    // Player 1's fourth visit is taken away (the checkout replaces it), and so is player 2's visit after it.
    expect(result.match.initiatorUserMatchState).toEqual(player([180, 180, 31], { oneHundredAndEightyCount: 2 }));
    expect(result.match.challengedUserMatchState).toEqual(player([60, 60, 60, 45]));
    expect(result.match.currentTurnPlayerSubject).toBe("user1_subject");
  });

  it("discards every later visit of both players when an earlier visit becomes the checkout", () => {
    // Player 1 started: 180, 180, 81 (60 left), then missed a double (0) and scored 20. The 81 was really a 141.
    const p1 = player([180, 180, 81, 0, 20], { oneHundredAndEightyCount: 2 });
    const p2 = player([100, 60, 60, 45, 26], { oneHundredCount: 1 });

    const result = editVisit(match(p1, p2), "player1", 2, 141);

    if (!result.ok || !("checkout" in result)) throw new Error("not a checkout");
    expect(result.checkout).toBe(141);
    expect(result.match.initiatorUserMatchState).toEqual(player([180, 180], { oneHundredAndEightyCount: 2 }));
    expect(result.match.challengedUserMatchState).toEqual(player([100, 60], { oneHundredCount: 1 }));
  });

  it("rewinds to before player 2's visit when it's player 2's that becomes the checkout", () => {
    // Player 1 started. Player 2: 180, 180, 41 (100 left) then 0; the 41 was really a 141.
    const p2 = player([180, 180, 41, 0], { oneHundredAndEightyCount: 2 });
    const p1 = player([60, 60, 60, 60, 60]);

    const result = editVisit(match(p1, p2), "player2", 2, 141);

    if (!result.ok || !("checkout" in result)) throw new Error("not a checkout");
    expect(result.match.challengedUserMatchState).toEqual(player([180, 180], { oneHundredAndEightyCount: 2 }));
    expect(result.match.initiatorUserMatchState).toEqual(player([60, 60, 60]));
    expect(result.match.currentTurnPlayerSubject).toBe("user2_subject");
  });

  it("only checks out with the visit being corrected, not from what was left before an earlier one", () => {
    // 141 left before the third visit (20), so a fourth visit of 141 would bust: 121 left before it.
    expect(editVisit(match(player([180, 180, 20, 60])), "player1", 3, 141)).toEqual({ ok: false, reason: "impossible", left: -20, darts: 12 });
  });

  it("refuses a checkout from a score that can't be finished in one visit", () => {
    // 501 - 332 = 169: a bogey number.
    expect(editVisit(match(player([180, 152, 100])), "player1", 2, 169)).toEqual({ ok: false, reason: "impossible", left: 0, darts: 9 });
  });

  it("refuses a score that would bust a later visit", () => {
    // 140 + 180 + 160 = 480, 21 left. Making the first visit 180 leaves 141 after 6 darts, so the 160 would bust.
    expect(editVisit(match(player([140, 180, 160])), "player1", 0, 180)).toEqual({ ok: false, reason: "impossible", left: -19, darts: 9 });
  });

  it("refuses a score that would leave 1", () => {
    expect(editVisit(match(player([180, 180, 81])), "player1", 2, 140)).toEqual({ ok: false, reason: "impossible", left: 1, darts: 9 });
  });

  it("changes only the score and the totals when the visit stays in the same band", () => {
    const start = match(player([60, 45]));

    const result = editVisit(start, "player1", 1, 41);

    if (!result.ok) throw new Error("refused");
    expect(result.match.initiatorUserMatchState).toEqual({
      ...start.initiatorUserMatchState,
      totalMatchScore: 101,
      firstNineScore: 101,
      scores: visits(60, 41),
    });
  });

  it("adjusts the first 9 score for a leg's first three visits only, leaving its darts alone", () => {
    const start = match(player([60, 45, 100, 26]));

    const third = editVisit(start, "player1", 2, 140);
    if (!third.ok) throw new Error("refused");
    expect(third.match.initiatorUserMatchState).toMatchObject({ firstNineScore: 245, firstNineDartsThrown: 9 });

    const fourth = editVisit(start, "player1", 3, 60);
    if (!fourth.ok) throw new Error("refused");
    expect(fourth.match.initiatorUserMatchState).toMatchObject({ firstNineScore: 205, firstNineDartsThrown: 9 });
  });

  describe("darts at a double", () => {
    // 501: 180, 180, 101 leaves 40; then 0, with 3 darts at a double (D20 missed three times).
    const onForty = () => match(withDoubles(player([180, 180, 101, 0], { oneHundredAndEightyCount: 2, oneHundredCount: 1 }), [0, 0, 0, 3]));

    it("gives what the corrected visit could have had at a double, so it can be asked", () => {
      const result = editVisit(onForty(), "player1", 3, 20);

      if (!result.ok || "checkout" in result) throw new Error("refused");
      // From 40, scoring 20: none (S4, S8, S8, all splits) to all three.
      expect(result.dartsAtDouble).toEqual({ min: 0, max: 3 });
    });

    it("keeps the corrected visit's count when its new score allows it, and uses the answer when given", () => {
      const kept = editVisit(onForty(), "player1", 3, 20);
      const answered = editVisit(onForty(), "player1", 3, 20, 1);

      if (!kept.ok || !answered.ok) throw new Error("refused");
      expect(kept.match.initiatorUserMatchState.scores[3].dartsAtDouble).toBe(3);
      expect(kept.match.initiatorUserMatchState.dartsAtDouble).toBe(3);
      expect(answered.match.initiatorUserMatchState.scores[3].dartsAtDouble).toBe(1);
      expect(answered.match.initiatorUserMatchState.dartsAtDouble).toBe(1);
    });

    it("moves a later visit's count into what its new score left allows, without asking, and the total with it", () => {
      // The 101 was a 61: 80 left before the 0, which can now be at most 2 darts at a double (a bust, after T20).
      const result = editVisit(onForty(), "player1", 2, 61);

      if (!result.ok || "checkout" in result) throw new Error("refused");
      // From 260, nothing can be at a double.
      expect(result.dartsAtDouble).toEqual({ min: 0, max: 0 });
      expect(result.match.initiatorUserMatchState.scores.map((v) => v.dartsAtDouble)).toEqual([0, 0, 0, 2]);
      expect(result.match.initiatorUserMatchState.dartsAtDouble).toBe(2);
    });

    it("gives the answer to the corrected visit only, not the later ones", () => {
      // 501: 180, 180, 81 leaves 60; then 20 (40 left) with 1 at a double, then 0 with 3.
      const start = match(withDoubles(player([180, 180, 81, 20, 0]), [0, 0, 0, 1, 3]));

      const result = editVisit(start, "player1", 3, 20, 2);

      if (!result.ok) throw new Error("refused");
      expect(result.match.initiatorUserMatchState.scores.map((v) => v.dartsAtDouble)).toEqual([0, 0, 0, 2, 3]);
      expect(result.match.initiatorUserMatchState.dartsAtDouble).toBe(5);
    });

    it("leaves earlier visits alone", () => {
      // An earlier visit's count that its score wouldn't allow stays: only the corrected visit and later ones change.
      const start = match(withDoubles(player([180, 180, 101, 0]), [1, 0, 0, 3]));

      const result = editVisit(start, "player1", 3, 0);

      if (!result.ok) throw new Error("refused");
      expect(result.match.initiatorUserMatchState.scores.map((v) => v.dartsAtDouble)).toEqual([1, 0, 0, 3]);
    });

    it("takes the discarded visits' darts at a double back off when a visit becomes the checkout", () => {
      // Player 1 started: 180, 180, 101 (40 left), then 0 with 3 darts at a double, then 20. The 101 was a 141.
      const p1 = withDoubles(player([180, 180, 101, 0, 20], { dartsAtDouble: 5 }), [0, 0, 0, 3, 2]);
      const p2 = withDoubles(player([100, 60, 60, 45]), [0, 0, 1, 2]);

      const result = editVisit(match(p1, p2), "player1", 2, 141);

      if (!result.ok || !("checkout" in result)) throw new Error("not a checkout");
      // Player 1's earlier darts at a double (5, from legs before) stay; player 2's before the checkout stay.
      expect(result.match.initiatorUserMatchState.dartsAtDouble).toBe(5);
      expect(result.match.challengedUserMatchState.dartsAtDouble).toBe(0);
      expect(result.match.challengedUserMatchState.scores.map((v) => v.dartsAtDouble)).toEqual([0, 0]);
    });
  });

  it("refuses to correct a visit that isn't there", () => {
    expect(() => editVisit(match(player([60])), "player1", 1, 60)).toThrow("No visit 1 for player1");
  });

  it("allows correcting a visit to no score", () => {
    const result = editVisit(match(player([60, 45])), "player1", 0, 0);

    if (!result.ok) throw new Error("refused");
    expect(result.match.initiatorUserMatchState.totalMatchScore).toBe(45);
  });

  it("refuses scores outside 0–180", () => {
    expect(editVisit(match(player([60])), "player1", 0, 181)).toEqual({ ok: false, reason: "out-of-range" });
    expect(editVisit(match(player([60])), "player1", 0, -1)).toEqual({ ok: false, reason: "out-of-range" });
  });
});
