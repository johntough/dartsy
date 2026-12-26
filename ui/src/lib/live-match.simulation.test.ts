import { describe, expect, it } from "vitest";
import { toBoard, toScorer } from "@/lib/board-device";
import { currentLegOf } from "@/lib/board-visits";
import { applyEvent, completeMatchData, liveMatchData, readLiveEvent, readLiveMatch } from "@/lib/live-match";
import { newMatch } from "@/lib/match-requests";
import { normaliseRestored } from "@/lib/match-storage";
import { matchView } from "@/lib/match-view";
import type { MatchData } from "@/lib/types";
import { simulateMatch } from "@/test/simulate-match";

/*
 * A viewer's scoreboard checked against the board's, by simulation (spec: tournament-live-viewing, Tests). Not run by
 * Stryker (vitest.mutation.config.ts): it would rerun for every mutant in the scoring files it goes through, taking
 * the mutation run from about a minute to eight. live-match.test.ts's own cases kill every mutant of live-match.ts.
 */

const INFO = { matchIndex: 4, top: "Ann", bottom: "Bob", round: "Final", bestOf: 3, startingScore: 501 };

describe("a viewer's scoreboard, against the board's own (tournament-live-viewing, Tests)", () => {
  /**
   * 150 simulated matches as a board scores them (src/test/simulate-match.ts: bots of every level, every starting score
   * and length, and a marker's corrections, to checkouts too), either player first. After each state, a viewer gets
   * what the board's saves publish: the leg under way as the board sends it (board-visits.ts), each leg as it's saved,
   * and the end; each read as an event from the channel and applied in order. Their scoreboard must be the board's.
   */
  it("is the board's after every visit, correction and leg, in 150 simulated matches", { timeout: 60_000 }, () => {
    let compared = 0;
    let corrections = 0;
    let legs = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const starter = seed % 2 === 0 ? "user1_subject" : "user2_subject";
      let first: MatchData | undefined;
      const played = simulateMatch(seed, (initialScore, bestOf) => {
        const match = newMatch("t-1:4:9", { idpSubject: "top", name: "Ann", location: "none" }, { initialScore, legs: bestOf, player2Name: "Bob", player2Subject: "bottom" });
        first = { ...match, currentLegStarterPlayerSubject: starter, currentTurnPlayerSubject: starter };
        return first;
      });
      corrections += played.corrections + played.checkoutCorrections;
      // The match as the viewer first reads it: just started on its board.
      const snapshot = { state: "live", board: 2, match: INFO, attempt: 9, legsPlayed: 0, seq: 0, matchState: toBoard(first!), currentLeg: null };
      let watched = readLiveMatch(JSON.parse(JSON.stringify(snapshot)));
      let seq = 0;

      for (const [visit, state] of played.states.entries()) {
        const legsPlayed = state.initiatorUserMatchState.legsWon + state.challengedUserMatchState.legsWon;
        const isLegWon = [...state.initiatorUserMatchState.scores, ...state.challengedUserMatchState.scores].some((score) => score.winningScore);
        let event: unknown;
        if (state.matchStatus === "COMPLETED") event = { type: "complete", attempt: 9, legsPlayed, seq: 0, matchState: toBoard(state) };
        else if (isLegWon) event = { type: "leg", attempt: 9, legsPlayed, seq: 0, matchState: toBoard(state) };
        else {
          const sent = currentLegOf(state);
          // Nothing's sent before a leg's first visit.
          if (sent === undefined) continue;
          event = { type: "visit", attempt: 9, legsPlayed, seq: (seq += 1), currentLeg: { starter: sent.starter, visits: sent.visits } };
        }
        const read = readLiveEvent(JSON.parse(JSON.stringify(event)));
        expect(read, `match ${seed}, state ${visit}`).toBeDefined();
        const applied = applyEvent(watched, read!);
        expect(applied.refetch, `match ${seed}, state ${visit}`).toBe(false);
        watched = applied.watched;
        if (isLegWon) {
          seq = 0;
          legs += 1;
        }

        const viewer = watched.state === "complete" ? completeMatchData(watched.matchState!) : watched.state === "live" ? liveMatchData(watched) : undefined;
        expect(viewer, `match ${seed}, state ${visit}`).toBeDefined();
        expect(matchView(viewer!), `match ${seed}, state ${visit}`).toEqual(matchView(normaliseRestored(toScorer(toBoard(state)))));
        compared += 1;
      }
      expect(watched.state, `match ${seed}`).toBe("complete");
    }
    // The simulation really covered what it's meant to.
    expect(compared).toBeGreaterThan(6000);
    expect(corrections).toBeGreaterThan(500);
    expect(legs).toBeGreaterThan(400);
  });
});
