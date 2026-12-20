import { describe, expect, it } from "vitest";
import {
  MAX_ATTEMPTS,
  MISSED,
  RESULTS,
  canAttempt,
  canResult,
  enterAttempt,
  finish,
  finish121Request,
  formatAttempts,
  formatResult,
  hasAttempt,
  highestOf,
  isCompleted,
  isFinished,
  isPossible,
  newGame,
  standingOf,
  targetsOf,
  undo,
  type Finish121Game,
} from "@/lib/finish-121";

/** The spec's example. */
const EXAMPLE = [0, 9, 3, 0, 6, 6, 9, 0, 6, 9, 0, 0];
/** Checks out every target from 121 up to, but not including, this one. */
const upTo = (target: number): number[] => Array(target - 121).fill(6);
const gameOf = (attempts: number[], finished = false): Finish121Game => ({ gameId: "g1", attempts, finished });

describe("the target and base", () => {
  it("start on 121", () => {
    expect(newGame("g1")).toEqual({ gameId: "g1", attempts: [], finished: false });
    expect(standingOf([])).toEqual({ target: 121, base: 121 });
  });

  it("go as the spec's example does", () => {
    expect(EXAMPLE.map((_, index) => standingOf(EXAMPLE.slice(0, index + 1)))).toEqual(
      [
        [121, 121], [122, 121], [123, 122], [122, 122], [123, 122], [124, 122],
        [125, 122], [124, 122], [125, 122], [126, 125], [125, 125], [125, 125],
      ].map(([target, base]) => ({ target, base })),
    );
    expect(targetsOf(EXAMPLE)).toEqual([121, 121, 122, 123, 122, 123, 124, 125, 124, 125, 126, 125]);
  });

  it.each<[string, number[], { target: number; base: number }]>([
    ["never fall below 121", [0, 0, 0], { target: 121, base: 121 }],
    ["have no new base within 6 or 9, but at a multiple of 5", [6, 9, 6], { target: 124, base: 121 }],
    ["have 125 as the base once it's checked out within 6", upTo(126), { target: 126, base: 125 }],
    ["not when it's only reached", upTo(125), { target: 125, base: 121 }],
    ["have the next multiple of 5 in turn", upTo(131), { target: 131, base: 130 }],
    ["have any target as the base once it's checked out with three darts", [...upTo(128), 3], { target: 129, base: 128 }],
  ])("%s", (_, attempts, standing) => {
    expect(standingOf(attempts)).toEqual(standing);
  });
});

describe("the highest checkout", () => {
  it.each<[string, number[], { checkout: number; attempts: number } | null]>([
    ["the spec's example", EXAMPLE, { checkout: 125, attempts: 10 }],
    ["nothing checked out", [0, 0], null],
    ["no attempts", [], null],
    ["the same checkout twice: the first counts", [0, 6, 0, 6], { checkout: 121, attempts: 2 }],
    ["a lower one after it", [3, 6, 6, 0, 0, 6], { checkout: 123, attempts: 3 }],
  ])("%s", (_, attempts, highest) => {
    expect(highestOf(attempts)).toEqual(highest);
  });
});

describe("what an attempt can be", () => {
  it("offers three darts at every target but the seven it can't be done at", () => {
    const targets = Array.from({ length: 50 }, (_, i) => 121 + i);
    expect(targets.filter((target) => !canResult(target, 3))).toEqual([159, 162, 163, 165, 166, 168, 169]);
    expect(RESULTS).toEqual([3, 6, 9, MISSED]);
    expect([6, 9, MISSED].every((result) => canResult(159, result))).toBe(true);
  });

  it("isn't entered if it can't have gone that way", () => {
    const at159 = gameOf(upTo(159));
    expect(enterAttempt(at159, 3)).toBe(at159);
    expect(enterAttempt(at159, 6).attempts).toEqual(upTo(160));
  });

  it.each<[string, number[], boolean]>([
    ["no attempts", [], true],
    ["the example", EXAMPLE, true],
    ["170 checked out", upTo(171), true],
    ["an attempt after it", [...upTo(171), 0], false],
    ["three darts at 162", [...upTo(162), 3], false],
  ])("a game with %s is possible: %s", (_, attempts, possible) => {
    expect(isPossible(attempts)).toBe(possible);
  });
});

describe("a game", () => {
  it("is completed, and finished, by checking out 170, and not before", () => {
    const at170 = gameOf(upTo(170));
    expect(isCompleted(at170.attempts)).toBe(false);
    expect(isFinished(at170)).toBe(false);
    const completed = enterAttempt(at170, 3);
    expect(isCompleted(completed.attempts)).toBe(true);
    expect(isFinished(completed)).toBe(true);
    expect(enterAttempt(completed, 0)).toBe(completed);
    expect(undo(completed)).toBe(completed);
    expect(finish(completed)).toBe(completed);
  });

  it("is finished by the player, after any attempt, and then can't change", () => {
    const started = newGame("g1");
    expect(hasAttempt(started)).toBe(false);
    expect(finish(started)).toBe(started);
    const finished = finish(enterAttempt(started, 0));
    expect(finished).toEqual(gameOf([0], true));
    expect(isFinished(finished)).toBe(true);
    expect(isCompleted(finished.attempts)).toBe(false);
    expect(canAttempt(finished)).toBe(false);
    expect(hasAttempt(finished)).toBe(false);
    expect(enterAttempt(finished, 6)).toBe(finished);
    expect(undo(finished)).toBe(finished);
  });

  it("takes back an attempt, with the base it made", () => {
    const game = enterAttempt(gameOf([0, 6]), 3);
    expect(standingOf(game.attempts)).toEqual({ target: 123, base: 122 });
    expect(undo(game)).toEqual(gameOf([0, 6]));
    const started = newGame("g1");
    expect(undo(started)).toBe(started);
  });

  it("has at most 500 attempts, and can still be undone or finished then", () => {
    const last = enterAttempt(gameOf(Array(MAX_ATTEMPTS - 1).fill(0)), 0);
    expect(last.attempts).toHaveLength(500);
    expect(canAttempt(last)).toBe(false);
    expect(enterAttempt(last, 0)).toBe(last);
    expect(hasAttempt(last)).toBe(true);
    expect(isFinished(finish(last))).toBe(true);
  });

  it("is sent as its attempts", () => {
    expect(finish121Request(gameOf([0, 9], true))).toEqual({ gameId: "g1", attempts: [0, 9] });
  });
});

describe("as shown", () => {
  it("names each result, and counts attempts", () => {
    expect(RESULTS.map(formatResult)).toEqual(["3 darts", "Within 6", "Within 9", "Missed"]);
    expect([1, 2].map(formatAttempts)).toEqual(["1 attempt", "2 attempts"]);
  });
});
