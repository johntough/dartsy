import { describe, expect, it } from "vitest";
import {
  DARTS_PER_ROUND,
  ROUNDS,
  START_SCORE,
  bobs27Request,
  canUndo,
  currentRound,
  enterRound,
  formatHits,
  formatPoints,
  formatScore,
  gradeOf,
  isBust,
  isFinished,
  isPossible,
  newGame,
  roundValue,
  roundsOf,
  scoreOf,
  targetName,
  totalHits,
  undo,
} from "@/lib/bobs-27";

const ID = "7c1d9e2f-3a4b-4c5d-8e6f-0a1b2c3d4e5f";

const play = (...hits: number[]) => hits.reduce(enterRound, newGame(ID));
const every = (hits: number, rounds = ROUNDS) => play(...Array(rounds).fill(hits));
const BUST = [0, 0, 0, 0, 0];

describe("a new game", () => {
  it("starts on 27 at double 1, of 21 rounds of three darts", () => {
    const game = newGame(ID);

    expect(game).toEqual({ gameId: ID, hits: [] });
    expect(scoreOf(game.hits)).toBe(27);
    expect(currentRound(game)).toBe(1);
    expect(isFinished(game)).toBe(false);
    expect([START_SCORE, ROUNDS, DARTS_PER_ROUND]).toEqual([27, 21, 3]);
  });
});

describe("scoring", () => {
  it("values each round as its double, and the last as the bullseye", () => {
    expect([1, 7, 20, 21].map(roundValue)).toEqual([2, 14, 40, 50]);
  });

  it("adds the value for each hit, and takes it off once for none", () => {
    expect(roundsOf([1, 0, 3, 2])).toEqual([
      { round: 1, hits: 1, points: 2, score: 29 },
      { round: 2, hits: 0, points: -4, score: 25 },
      { round: 3, hits: 3, points: 18, score: 43 },
      { round: 4, hits: 2, points: 16, score: 59 },
    ]);
    expect(scoreOf([1, 0, 3, 2])).toBe(59);
  });

  it("scores 1,437 for every dart, and 497 for one hit at each target", () => {
    expect(scoreOf(every(3).hits)).toBe(1437);
    expect(scoreOf(every(1).hits)).toBe(497);
  });

  it("counts every dart that hit", () => {
    expect(totalHits([1, 0, 3, 2])).toBe(6);
    expect(totalHits([])).toBe(0);
  });
});

describe("finishing", () => {
  it("ends after the bullseye, and not before", () => {
    const beforeLast = every(1, 20);
    expect(isFinished(beforeLast)).toBe(false);
    expect(currentRound(beforeLast)).toBe(21);

    const game = enterRound(beforeLast, 0);

    expect(isFinished(game)).toBe(true);
    expect(currentRound(game)).toBeNull();
    expect(scoreOf(game.hits)).toBe(397);
    expect(enterRound(game, 3)).toBe(game);
  });

  it("ends with a bust: missing everything, at double 5 on -3", () => {
    expect(isFinished(play(0, 0, 0, 0))).toBe(false);

    const game = play(...BUST);

    expect(scoreOf(game.hits)).toBe(-3);
    expect(isFinished(game)).toBe(true);
    expect(enterRound(game, 3)).toBe(game);
  });

  it("isBust: 0 or below", () => {
    expect([1, -1, -3].map(isBust)).toEqual([false, true, true]);
  });

  it("isPossible: nothing thrown after a bust", () => {
    expect([[], BUST, every(1).hits].map(isPossible)).toEqual([true, true, true]);
    expect(isPossible([...BUST, 3])).toBe(false);
    // Back above 0 by the end, but it was over at double 5.
    expect(isPossible([...BUST, 3, 3, 3])).toBe(false);
  });
});

describe("undo", () => {
  it("takes back the last round, whatever it was", () => {
    expect(canUndo(play(2, 0))).toBe(true);
    expect(undo(play(2, 0))).toEqual(play(2));
    expect(undo(play(2))).toEqual(newGame(ID));
  });

  it("has nothing to undo before the first round, or once the game is finished", () => {
    for (const game of [newGame(ID), play(...BUST), every(1)]) {
      expect(canUndo(game)).toBe(false);
      expect(undo(game)).toBe(game);
    }
  });
});

describe("gradeOf", () => {
  it.each([
    [-49, "Off day"],
    [-1, "Off day"],
    [0, "Off day"],
    [1, "Improving"],
    [99, "Improving"],
    [100, "Consistent"],
    [199, "Consistent"],
    [200, "Strong"],
    [599, "Strong"],
    [600, "Elite"],
    [1437, "Elite"],
  ])("%i is %s", (score, grade) => {
    expect(gradeOf(score)).toBe(grade);
  });
});

describe("how it reads", () => {
  it("names targets, scores, points and hits", () => {
    expect([1, 20, 21].map(targetName)).toEqual(["Double 1", "Double 20", "Bullseye"]);
    expect([187, -3].map(formatScore)).toEqual(["187", "−3"]);
    expect([14, -10].map(formatPoints)).toEqual(["+14", "−10"]);
    expect([0, 1, 2, 3].map(formatHits)).toEqual(["0 hits", "1 hit", "2 hits", "3 hits"]);
  });
});

describe("bobs27Request", () => {
  it("is the game's ID and a copy of its hits, with no score: the server works that out", () => {
    const game = play(...BUST);
    const request = bobs27Request(game);
    game.hits.push(3);

    expect(request).toEqual({ gameId: ID, hitsPerDouble: BUST });
  });
});
