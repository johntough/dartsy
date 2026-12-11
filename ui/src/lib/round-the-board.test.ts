import { describe, expect, it } from "vitest";
import {
  DOUBLES,
  MAX_DARTS_PER_DOUBLE,
  canMiss,
  canUndo,
  hit,
  isFinished,
  miss,
  newGame,
  percentage,
  roundTheBoardRequest,
  successRate,
  targetDouble,
  totalDarts,
  undo,
  type RoundTheBoardGame,
} from "@/lib/round-the-board";

const ID = "3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c";

/** A game after the given darts: "h" a hit, "m" a miss. */
function play(darts: string, game = newGame(ID)): RoundTheBoardGame {
  for (const dart of darts) game = dart === "h" ? hit(game) : miss(game);
  return game;
}

/** A finished game: `misses` misses before the hit at every double. */
function finished(misses = 0): RoundTheBoardGame {
  return play(("m".repeat(misses) + "h").repeat(DOUBLES));
}

describe("a new game", () => {
  it("aims at double 1, with no darts thrown", () => {
    const game = newGame(ID);

    expect(game).toEqual({ gameId: ID, completed: [], current: 0 });
    expect(targetDouble(game)).toBe(1);
    expect(totalDarts(game)).toBe(0);
    expect(isFinished(game)).toBe(false);
  });

  it("is 20 doubles, at most 100 darts at each", () => {
    expect(DOUBLES).toBe(20);
    expect(MAX_DARTS_PER_DOUBLE).toBe(100);
  });
});

describe("throwing", () => {
  it("a miss adds a dart at the target, which stays the same", () => {
    const game = play("mm");

    expect(game.current).toBe(2);
    expect(targetDouble(game)).toBe(1);
    expect(totalDarts(game)).toBe(2);
  });

  it("a hit records the darts it took, the hit included, and moves on to the next double", () => {
    const game = play("mmh");

    expect(game).toEqual({ gameId: ID, completed: [3], current: 0 });
    expect(targetDouble(game)).toBe(2);
    expect(totalDarts(game)).toBe(3);
  });

  it("counts the darts at every double, and in all", () => {
    const game = play("hmhmmhm");

    expect(game.completed).toEqual([1, 2, 3]);
    expect(game.current).toBe(1);
    expect(targetDouble(game)).toBe(4);
    expect(totalDarts(game)).toBe(7);
  });

  it("finishes with the hit on double 20, and nothing more can be thrown", () => {
    const beforeLast = play("h".repeat(19));
    expect(targetDouble(beforeLast)).toBe(20);
    expect(isFinished(beforeLast)).toBe(false);

    const game = hit(beforeLast);

    expect(isFinished(game)).toBe(true);
    expect(targetDouble(game)).toBeNull();
    expect(canMiss(game)).toBe(false);
    expect(miss(game)).toBe(game);
    expect(hit(game)).toBe(game);
  });

  it("allows 99 misses at a double, so its 100th dart has to be the hit", () => {
    const at98 = play("m".repeat(98));
    expect(canMiss(at98)).toBe(true);

    const at99 = miss(at98);
    expect(at99.current).toBe(99);
    expect(canMiss(at99)).toBe(false);
    expect(miss(at99)).toBe(at99);

    expect(hit(at99).completed).toEqual([MAX_DARTS_PER_DOUBLE]);
  });
});

describe("undo", () => {
  it("has nothing to undo before the first dart, or once the game is finished", () => {
    expect(canUndo(newGame(ID))).toBe(false);
    expect(undo(newGame(ID))).toEqual(newGame(ID));
    expect(canUndo(finished())).toBe(false);
    expect(undo(finished())).toEqual(finished());
  });

  it("takes back a miss", () => {
    const game = play("hmm");

    expect(canUndo(game)).toBe(true);
    expect(undo(game)).toEqual(play("hm"));
  });

  it("takes back a hit: the double before is the target again, with its misses", () => {
    const game = play("hmmh");

    expect(undo(game)).toEqual({ gameId: ID, completed: [1], current: 2 });
    expect(targetDouble(undo(game))).toBe(2);
  });

  it("takes back the first hit, back to the start", () => {
    expect(undo(play("h"))).toEqual(newGame(ID));
  });

  it("can take back every dart, one at a time", () => {
    let game = play("mhmmhh");
    for (let dart = 0; dart < 6; dart++) game = undo(game);

    expect(game).toEqual(newGame(ID));
  });
});

describe("successRate", () => {
  it.each([
    [0, "100.0%"], // 20 darts
    [4, "20.0%"], // 100 darts
    [3, "25.0%"], // 80 darts
  ])("is the doubles hit per dart, to one decimal place: %i misses at each double gives %s", (misses, rate) => {
    expect(successRate(finished(misses))).toBe(rate);
  });

  it("rounds to one decimal place", () => {
    // 20 doubles in 23 darts: 86.96%.
    expect(successRate(play("mmm" + "h".repeat(20)))).toBe("87.0%");
    // 20 in 81: 24.69%.
    expect(successRate(play("m".repeat(61) + "h".repeat(20)))).toBe("24.7%");
  });

  it("counts the game so far, and is 0.0% before the first dart", () => {
    expect(successRate(newGame(ID))).toBe("0.0%");
    expect(successRate(play("mmmh"))).toBe("25.0%");
  });
});

describe("percentage", () => {
  it("is hits per dart, to one decimal place", () => {
    expect(percentage(1, 1)).toBe("100.0%");
    expect(percentage(1, 3)).toBe("33.3%");
    expect(percentage(1, 100)).toBe("1.0%");
    expect(percentage(20, 81)).toBe("24.7%");
  });

  it("is 0.0% with no darts", () => {
    expect(percentage(0, 0)).toBe("0.0%");
  });
});

describe("roundTheBoardRequest", () => {
  it("is the game's ID and the darts at each double", () => {
    const game = finished(1);

    expect(roundTheBoardRequest(game)).toEqual({ gameId: ID, dartsPerDouble: Array(20).fill(2) });
  });

  it("is a copy, so a later change to the game can't change what was sent", () => {
    const game = finished();
    const request = roundTheBoardRequest(game);
    game.completed.push(5);

    expect(request.dartsPerDouble).toHaveLength(20);
  });
});
