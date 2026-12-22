import { describe, expect, it } from "vitest";
import { newMatch } from "@/lib/match-requests";
import { matchView } from "@/lib/match-view";
import type { MatchData } from "@/lib/types";
import { applyVisit } from "@/lib/visit";

const started = (): MatchData => ({
  ...newMatch("m-1", { idpSubject: "ann", name: "Ann", location: "gb" }, { initialScore: 501, legs: 3, player2Name: "Bob", player2Subject: "bob" }),
  currentLegStarterPlayerSubject: "user2_subject",
  currentTurnPlayerSubject: "user2_subject",
});

describe("matchView (what the scoring screen shows, for the scorer and for viewers)", () => {
  it("is blank without a match", () => {
    const blank = matchView(null);
    expect(blank.gameConfig).toBeNull();
    expect(blank.scores).toEqual({ player1: 0, player2: 0 });
    expect(blank.legHistory).toEqual({ player1: [], player2: [] });
    expect(blank.stats.player1).toEqual({
      highestCheckout: 0,
      bestLeg: null,
      oneHundredAndEightyCount: 0,
      oneHundredAndFortyCount: 0,
      oneHundredCount: 0,
      totalMatchScore: 0,
      totalMatchDartsThrown: 0,
      firstNineScore: 0,
      firstNineDartsThrown: 0,
      dartsAtDouble: 0,
      doublesHit: 0,
    });
    expect(blank.stats.player2).toEqual(blank.stats.player1);
    expect(blank.stats.player2).not.toBe(blank.stats.player1);
    expect(blank.matchAverages).toEqual({ player1: 0, player2: 0 });
    expect([blank.currentPlayer, blank.legStarter, blank.player1Name, blank.player2Name]).toEqual(["player2", "player2", "", ""]);
  });

  it("gives the scoreboard, the leg's visits and the stats of a match", () => {
    let match = applyVisit(started(), "player2", { kind: "score", score: 140, dartsAtDouble: 0 });
    match = applyVisit(match, "player1", { kind: "score", score: 45, dartsAtDouble: 1 });
    match = applyVisit(match, "player2", { kind: "score", score: 100, dartsAtDouble: 0 });
    match.initiatorUserMatchState.legsWon = 1;
    match.initiatorUserMatchState.doublesHit = 1;
    match.initiatorUserMatchState.dartsAtDouble = 4;

    const view = matchView(match);
    expect(view.gameConfig).toEqual({
      initialScore: 501,
      legs: 3,
      player1Name: "Ann",
      player2Name: "Bob",
      player2Subject: "bob",
      player1Location: "gb",
      legsWon: { player1: 1, player2: 0 },
    });
    expect(view.scores).toEqual({ player1: 456, player2: 261 });
    expect(view.currentPlayer).toBe("player1");
    expect(view.legStarter).toBe("player2");
    expect(view.legHistory.player2.map((visit) => visit.roundScore)).toEqual([140, 100]);
    expect(view.stats.player2).toMatchObject({ oneHundredAndFortyCount: 1, oneHundredCount: 1, totalMatchScore: 240, totalMatchDartsThrown: 6 });
    expect(view.matchAverages).toEqual({ player1: 45, player2: 120 });
    expect(view.firstNineAverages).toEqual({ player1: 45, player2: 120 });
    expect(view.legAverages).toEqual({ player1: 45, player2: 120 });
    expect(view.checkoutPercentages).toEqual({ player1: { hit: 1, darts: 4 }, player2: { hit: 0, darts: 0 } });
    expect([view.player1Name, view.player2Name]).toEqual(["Ann", "Bob"]);
  });

  it("counts a leg's average from its own visits, not the match's", () => {
    const match = applyVisit(started(), "player2", { kind: "score", score: 60, dartsAtDouble: 0 });
    match.challengedUserMatchState.totalMatchScore = 1000;
    match.challengedUserMatchState.totalMatchDartsThrown = 30;
    expect(matchView(match).legAverages.player2).toBe(60);
    expect(matchView(match).matchAverages.player2).toBe(100);
  });
});
