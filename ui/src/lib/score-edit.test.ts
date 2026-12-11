import { describe, expect, it } from "vitest";
import { editVisit } from "@/lib/score-edit";
import type { MatchData, UserMatchState } from "@/lib/types";

const visits = (...scores: number[]) =>
  scores.map((roundScore, i) => ({ roundScore, roundIndex: i + 1, winningScore: false, userSubject: "user1_subject" }));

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

  it("refuses a score that would leave the player on 0 (the leg would already be won)", () => {
    // 180 + 180 + 81 = 441, 60 left; making the third visit 141 reaches 0 at 9 darts.
    expect(editVisit(match(player([180, 180, 81])), "player1", 2, 141)).toEqual({ ok: false, reason: "impossible", left: 0, darts: 9 });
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
