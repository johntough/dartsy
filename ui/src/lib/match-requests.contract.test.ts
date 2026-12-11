import { describe, expect, it } from "vitest";
import type { z } from "zod";
// match-engine's own request schemas: this checks the API contract from the UI's side. They import zod from
// match-engine/node_modules, so run `npm ci` in match-engine too (CI does).
import {
  MatchConfigRequestSchema,
  MatchStateSchema,
  ProfileUpdateSchema,
} from "../../../match-engine/src/match-state";
import { implausibility } from "../../../match-engine/src/match-rules";
import { RoundTheBoardRequestSchema } from "../../../match-engine/src/round-the-board";
import { skillFor, throwVisit } from "@/lib/bot";
import { mulberry32 } from "@/lib/bot/rng";
import { configureRequest, newMatch, profileUpdate } from "@/lib/match-requests";
import { legsPlayed } from "@/lib/match-storage";
import { DOUBLES, MAX_DARTS_PER_DOUBLE, hit, miss, newGame, roundTheBoardRequest } from "@/lib/round-the-board";
import { editVisit } from "@/lib/score-edit";
import type { MatchData } from "@/lib/types";
import { applyVisit, checkoutDartCounts, hasWonMatch, stateKey, type VisitOutcome, type VisitPlayer } from "@/lib/visit";

/*
 * match-engine parses leniently: an unknown key is dropped and a missing number, boolean or string reads as 0, false
 * or null. So a renamed field on either side wouldn't fail a request: it would quietly save 0. These tests send real
 * request bodies, built by the UI's own code, through match-engine's schemas and check that every field arrives:
 * the body and the parsed result have exactly the same fields, all the way down.
 */

const profile = { idpSubject: "sub-alice", name: "Alice", location: "GB" };
const config = { initialScore: 501, legs: 3, player2Name: "Bob", player2Subject: "user2_subject" };

/** Every field path in a JSON value, with array items as "[]", e.g. "initiatorUserMatchState.scores[].roundScore". */
function fieldPaths(value: unknown, prefix = ""): string[] {
  if (Array.isArray(value)) {
    // An empty list still counts as a field, so a list the server would default to [] can't go unnoticed.
    return value.length === 0 ? [prefix] : [...new Set(value.flatMap((item) => fieldPaths(item, `${prefix}[]`)))];
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, child]) => fieldPaths(child, prefix === "" ? key : `${prefix}.${key}`));
  }
  return [prefix];
}

/** The body as sent (JSON), parsed by match-engine; fails if any field was dropped or had to be defaulted. */
function sendThrough<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const sent: unknown = JSON.parse(JSON.stringify(body));
  const parsed = schema.parse(sent);
  expect(fieldPaths(parsed).sort()).toEqual(fieldPaths(sent).sort());
  return parsed;
}

describe("request bodies, read with match-engine's schemas", () => {
  it("POST /match/local/configure", () => {
    const parsed = sendThrough(MatchConfigRequestSchema, configureRequest(profile, config));

    expect(parsed).toMatchObject({ initiatorUserName: "Alice", initialStartingScore: 501, totalLegs: 3 });
  });

  it("PUT /match/local/{matchId}/updateState: a new match", () => {
    sendThrough(MatchStateSchema, newMatch("m1", profile, config));
  });

  it("PUT /match/local/{matchId}/updateState: a match in progress, with visits in the leg", () => {
    let match = newMatch("m1", profile, config);
    match = applyVisit(match, "player1", { kind: "score", score: 180 });
    match = applyVisit(match, "player2", { kind: "score", score: 100 });
    match = applyVisit(match, "player1", { kind: "bust" });

    const parsed = sendThrough(MatchStateSchema, match);

    expect(parsed.initiatorUserMatchState).toMatchObject({ oneHundredAndEightyCount: 1, totalMatchDartsThrown: 6 });
    expect(parsed.initiatorUserMatchState.scores).toHaveLength(2);
    expect(parsed.challengedUserMatchState.oneHundredCount).toBe(1);
  });

  it("PUT /match/local/{matchId}/updateState: a completed match, with the stats match-completion counts", () => {
    let match = newMatch("m1", profile, { ...config, legs: 1 });
    match = applyVisit(match, "player1", { kind: "score", score: 180 });
    match = applyVisit(match, "player2", { kind: "score", score: 60 });
    match = applyVisit(match, "player1", { kind: "score", score: 180 });
    match = applyVisit(match, "player2", { kind: "score", score: 60 });
    match = applyVisit(match, "player1", { kind: "checkout", score: 141, darts: 3 });
    expect(hasWonMatch(match, "player1")).toBe(true);
    match = { ...match, matchStatus: "COMPLETED" };

    const parsed = sendThrough(MatchStateSchema, match);

    expect(parsed.matchStatus).toBe("COMPLETED");
    expect(parsed.initiatorUserMatchState).toMatchObject({
      legsWon: 1,
      highestCheckout: 141,
      bestLeg: 9,
      oneHundredAndEightyCount: 2,
      oneHundredAndFortyCount: 1,
      totalMatchScore: 501,
      totalMatchDartsThrown: 9,
    });
    expect(parsed.legs).toEqual([
      { starter: "initiator", winner: "initiator", checkoutDarts: 3, initiator: [180, 180, 141], challenged: [60, 60] },
    ]);
  });

  it("PUT /user/me/profile", () => {
    expect(sendThrough(ProfileUpdateSchema, profileUpdate({ ...profile, name: "New Name" }))).toEqual({
      name: "New Name",
      location: "GB",
    });
  });

  it("POST /practice/roundTheBoard: a perfect game, and the slowest the UI allows", () => {
    let perfect = newGame("3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c");
    let slowest = newGame("5a1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e");
    for (let double = 0; double < DOUBLES; double++) {
      perfect = hit(perfect);
      // Miss until the UI allows no more, then hit.
      for (let dart = 0; dart < MAX_DARTS_PER_DOUBLE; dart++) slowest = miss(slowest);
      slowest = hit(slowest);
    }

    expect(sendThrough(RoundTheBoardRequestSchema, roundTheBoardRequest(perfect)).dartsPerDouble).toEqual(Array(20).fill(1));
    expect(sendThrough(RoundTheBoardRequestSchema, roundTheBoardRequest(slowest)).dartsPerDouble).toEqual(
      Array(20).fill(MAX_DARTS_PER_DOUBLE),
    );
  });

  it("would catch a field match-engine doesn't know (a rename on either side)", () => {
    const renamed = { ...newMatch("m1", profile, config), totalNumberOfLegs: 3 } as unknown;

    expect(() => sendThrough(MatchStateSchema, renamed)).toThrow();
  });
});

/**
 * A whole match as the UI plays it: two bots of random levels, a random starting score and length from the setup
 * screen's options, and now and then a marker's correction of an earlier visit (sometimes to the score that was left,
 * making it the leg's checkout). Returns every state the UI could save.
 */
function simulateMatch(seed: number): { states: MatchData[]; corrections: number; checkoutCorrections: number } {
  const rng = mulberry32(seed);
  const pick = <T,>(options: readonly T[]): T => options[Math.floor(rng() * options.length)]!;
  const start = pick([301, 501, 801, 1001]);
  const levels = { player1: pick([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), player2: pick([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) };
  let match = newMatch("m1", profile, { ...config, initialScore: start, legs: pick([1, 3, 5, 7]) });
  const states: MatchData[] = [];
  let corrections = 0;
  let checkoutCorrections = 0;
  const result = () => ({ states, corrections, checkoutCorrections });

  /** As use-game's finalizeWinner, then startNewLeg, once `winner`'s checkout is applied. Returns whether the match is won. */
  const legWon = (won: MatchData, winner: VisitPlayer): boolean => {
    if (hasWonMatch(won, winner)) {
      states.push({ ...won, matchStatus: "COMPLETED" });
      return true;
    }
    states.push(won);
    match = {
      ...won,
      initiatorUserMatchState: { ...won.initiatorUserMatchState, scores: [] },
      challengedUserMatchState: { ...won.challengedUserMatchState, scores: [] },
    };
    return false;
  };

  for (let visits = 0; visits < 5000; visits++) {
    const player: VisitPlayer = match.currentTurnPlayerSubject === "user1_subject" ? "player1" : "player2";
    const left = start - match[stateKey(player)].scores.reduce((sum, visit) => sum + visit.roundScore, 0);
    const visit = throwVisit(left, skillFor(levels[player]), rng);
    // As use-game's playBotVisit turns a bot's visit into an outcome.
    const outcome: VisitOutcome =
      visit.kind === "checkout" ? { kind: "checkout", score: visit.score, darts: visit.darts.length }
      : visit.kind === "bust" ? { kind: "bust" }
      : { kind: "score", score: visit.score };
    match = applyVisit(match, player, outcome);

    if (outcome.kind === "checkout") {
      if (legWon(match, player)) return result();
      continue;
    }

    const corrected = pick(["player1", "player2"] as const);
    const visitsSoFar = match[stateKey(corrected)].scores;
    if (visitsSoFar.length > 0 && rng() < 0.1) {
      const row = Math.floor(rng() * visitsSoFar.length);
      // Half the time, the score that was left before the visit: a checkout, if it can be finished in one visit.
      const leftBefore = start - visitsSoFar.slice(0, row).reduce((sum, visit) => sum + visit.roundScore, 0);
      const score = rng() < 0.5 && leftBefore <= 180 ? leftBefore : Math.floor(rng() * 181);
      const edit = editVisit(match, corrected, row, score);
      if (edit.ok && "checkout" in edit) {
        // As use-game's handleCheckoutDartsSelected, with the darts chosen in the dialog.
        checkoutCorrections++;
        const darts = pick(checkoutDartCounts(edit.checkout));
        if (legWon(applyVisit(edit.match, corrected, { kind: "checkout", score: edit.checkout, darts }), corrected)) return result();
        continue;
      }
      if (edit.ok) {
        match = edit.match;
        corrections++;
      }
    }
    states.push(match);
  }
  throw new Error(`Match ${seed} didn't finish`);
}

describe("match-engine's plausibility rules (match-engine/src/match-rules.ts)", () => {
  it("accept every state of 300 simulated matches, corrections (to checkouts too) included", () => {
    let completed = 0;
    let corrections = 0;
    let checkoutCorrections = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const result = simulateMatch(seed);
      for (const state of result.states) {
        const reason = implausibility(MatchStateSchema.parse(JSON.parse(JSON.stringify(state))));
        const darts = state.initiatorUserMatchState.totalMatchDartsThrown;
        expect(reason, `match ${seed}, after ${darts} darts`).toBeUndefined();
      }
      // Every leg was recorded, so the rules added the legs up against the totals at every leg end.
      const final = result.states.at(-1)!;
      expect(final.legs, `match ${seed}`).toHaveLength(legsPlayed(final));
      completed++;
      corrections += result.corrections;
      checkoutCorrections += result.checkoutCorrections;
    }
    // The simulation really covered what it's meant to.
    expect(completed).toBe(300);
    expect(corrections).toBeGreaterThan(100);
    expect(checkoutCorrections).toBeGreaterThan(20);
  });
});
