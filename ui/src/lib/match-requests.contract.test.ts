import { describe, expect, it } from "vitest";
import type { z } from "zod";
// match-engine's own request schemas: this checks the API contract from the UI's side. The match's are
// shared/'s. They import zod from their own node_modules, so run `npm ci` in match-engine and shared too (CI does).
import {
  MatchConfigRequestSchema,
  MatchStateSchema,
  ProfileUpdateSchema,
} from "../../../shared/src/match-state";
import { implausibility } from "../../../shared/src/match-rules";
import { Bobs27RequestSchema } from "../../../match-engine/src/bobs-27";
import { CricketRequestSchema } from "../../../match-engine/src/cricket";
import { Finish121RequestSchema } from "../../../match-engine/src/finish-121";
import { RoundTheBoardRequestSchema } from "../../../match-engine/src/round-the-board";
import { skillFor, throwVisit } from "@/lib/bot";
import { mulberry32 } from "@/lib/bot/rng";
import { configureRequest, newMatch, profileUpdate } from "@/lib/match-requests";
import { legsPlayed } from "@/lib/match-storage";
import * as bobs27 from "@/lib/bobs-27";
import { botVisitFor } from "@/lib/bot/bot";
import * as cricket from "@/lib/cricket";
import * as finish121 from "@/lib/finish-121";
import { DOUBLES, MAX_DARTS_PER_DOUBLE, hit, miss, newGame, roundTheBoardRequest } from "@/lib/round-the-board";
import { type DoublesRange, botDartsAtDouble, dartsAtDoubleRange, type DoublesVisit } from "@/lib/doubles";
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
    match = applyVisit(match, "player1", { kind: "score", score: 180, dartsAtDouble: 0 });
    match = applyVisit(match, "player2", { kind: "score", score: 100, dartsAtDouble: 0 });
    match = applyVisit(match, "player1", { kind: "bust", dartsAtDouble: 0 });

    const parsed = sendThrough(MatchStateSchema, match);

    expect(parsed.initiatorUserMatchState).toMatchObject({ oneHundredAndEightyCount: 1, totalMatchDartsThrown: 6 });
    expect(parsed.initiatorUserMatchState.scores).toHaveLength(2);
    expect(parsed.challengedUserMatchState.oneHundredCount).toBe(1);
  });

  it("PUT /match/local/{matchId}/updateState: a completed match, with the stats match-completion counts", () => {
    let match = newMatch("m1", profile, { ...config, legs: 1 });
    match = applyVisit(match, "player1", { kind: "score", score: 180, dartsAtDouble: 0 });
    match = applyVisit(match, "player2", { kind: "score", score: 60, dartsAtDouble: 0 });
    match = applyVisit(match, "player1", { kind: "score", score: 180, dartsAtDouble: 0 });
    match = applyVisit(match, "player2", { kind: "score", score: 60, dartsAtDouble: 0 });
    match = applyVisit(match, "player1", { kind: "checkout", score: 141, darts: 3, dartsAtDouble: 1 });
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
      dartsAtDouble: 1,
      doublesHit: 1,
    });
    expect(parsed.legs).toEqual([
      {
        starter: "initiator",
        winner: "initiator",
        checkoutDarts: 3,
        initiator: [180, 180, 141],
        challenged: [60, 60],
        dartsAtDouble: { initiator: 1, challenged: 0 },
      },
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

  it("POST /practice/bobs27: every game the UI can finish, and none it can't", () => {
    for (const hits of [0, 1, 2, 3]) {
      let game = bobs27.newGame("7c1d9e2f-3a4b-4c5d-8e6f-0a1b2c3d4e5f");
      while (!bobs27.isFinished(game)) {
        expect(Bobs27RequestSchema.safeParse(bobs27.bobs27Request(game)).success).toBe(false);
        game = bobs27.enterRound(game, hits);
      }
      expect(sendThrough(Bobs27RequestSchema, bobs27.bobs27Request(game)).hitsPerDouble).toEqual(game.hits);
    }
  });

  it("POST /practice/finish121: every attempt the UI offers at each target, and none it doesn't", () => {
    let game = finish121.newGame("9e3f1a4b-5c6d-4e7f-8a9b-2c3d4e5f6a7b");
    while (!finish121.isFinished(game)) {
      for (const result of finish121.RESULTS) {
        const attempts = [...game.attempts, result];
        const offered = finish121.enterAttempt(game, result) !== game;
        expect(finish121.isPossible(attempts)).toBe(offered);
        expect(Finish121RequestSchema.safeParse(finish121.finish121Request({ ...game, attempts })).success).toBe(offered);
      }
      game = finish121.enterAttempt(game, 6);
    }
    expect(sendThrough(Finish121RequestSchema, finish121.finish121Request(game)).attempts).toEqual(Array(50).fill(6));
    expect(Finish121RequestSchema.safeParse(finish121.finish121Request({ ...game, attempts: [...game.attempts, 0] })).success).toBe(false);
  });

  it("POST /practice/cricket: a game the UI played is accepted once it's won, and not before or after", () => {
    // The player throws random darts at the targets, the bot its own visits: 40 games, at every level, either first.
    const darts = ["M", "S25", "D25", ...[20, 19, 18, 17, 16, 15].flatMap((n) => [`S${n}`, `D${n}`, `T${n}`])];
    const random = mulberry32(2015);
    let finished = 0;
    for (let n = 0; n < 40; n++) {
      let game = cricket.newGame(`4b8e2f1c-7d3a-4e9b-a5c6-1f2e3d4c5b${String(n).padStart(2, "0")}`, (n % 6) + 1, n % 2 === 0 ? "player" : "bot");
      while (cricket.canThrow(game)) {
        game =
          cricket.toThrow(game) === "bot"
            ? cricket.addBotVisit(game, botVisitFor(game))
            : cricket.enterDart(game, darts[Math.floor(random() * darts.length)]!);
        expect(CricketRequestSchema.safeParse(cricket.cricketRequest(game)).success).toBe(cricket.isFinished(game));
      }
      if (!cricket.isFinished(game)) continue;
      finished += 1;
      const sent = sendThrough(CricketRequestSchema, cricket.cricketRequest(game));
      expect(sent.visits).toEqual(game.visits);
      const after = { ...game, visits: [...game.visits.slice(0, -1), [...game.visits.at(-1)!, "M"].slice(0, 3)] };
      const another = { ...game, visits: [...game.visits, ["M"]] };
      for (const past of [after, another]) {
        if (past.visits.flat().length === game.visits.flat().length) continue;
        expect(CricketRequestSchema.safeParse(cricket.cricketRequest(past)).success).toBe(false);
      }
    }
    expect(finished).toBeGreaterThan(30);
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
  /** A marker's answer to "how many darts at a double?": any count the maths allows. */
  const answer = (range: DoublesRange) => range.min + Math.floor(rng() * (range.max - range.min + 1));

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
    // Darts at a double as a bot counts them (use-game's playBotVisit), or as a marker would answer: any count the
    // maths allows for the visit.
    const doublesVisit: DoublesVisit =
      visit.kind === "checkout" ? { kind: "checkout", darts: visit.darts.length } : visit.kind === "bust" ? visit : { kind: "score", score: visit.score };
    const dartsAtDouble = rng() < 0.5 ? botDartsAtDouble(left, visit.darts) : answer(dartsAtDoubleRange(left, doublesVisit));
    const outcome: VisitOutcome =
      visit.kind === "checkout" ? { kind: "checkout", score: visit.score, darts: visit.darts.length, dartsAtDouble }
      : visit.kind === "bust" ? { kind: "bust", dartsAtDouble }
      : { kind: "score", score: visit.score, dartsAtDouble };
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
        // As use-game's handleCheckoutDartsSelected, with the darts and the darts missed chosen in the dialogs.
        checkoutCorrections++;
        const darts = pick(checkoutDartCounts(edit.checkout));
        const dartsAtDouble = answer(dartsAtDoubleRange(edit.checkout, { kind: "checkout", darts }));
        const won = applyVisit(edit.match, corrected, { kind: "checkout", score: edit.checkout, darts, dartsAtDouble });
        if (legWon(won, corrected)) return result();
        continue;
      }
      if (edit.ok && edit.dartsAtDouble.min !== edit.dartsAtDouble.max) {
        const answered = editVisit(match, corrected, row, score, answer(edit.dartsAtDouble));
        if (answered.ok) match = answered.match;
        corrections++;
        states.push(match);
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

describe("match-engine's plausibility rules (shared/src/match-rules.ts)", () => {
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
    // Seconds rather than milliseconds under coverage: every visit's darts at a double are worked out dart by dart.
  }, 30_000);
});
