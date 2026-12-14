import { describe, expect, it } from "vitest";
import type { Target } from "@/lib/bot/board";
import type { Dart } from "@/lib/bot/bot";
import {
  botDartsAtDouble,
  clampToRange,
  dartsAtDoubleRange,
  formatCheckoutPercentage,
  isOneDartFinish,
  storedVisitRange,
} from "@/lib/doubles";

describe("isOneDartFinish", () => {
  it("is an even number from 2 to 40, or the bull", () => {
    expect([2, 4, 18, 38, 40, 50].every(isOneDartFinish)).toBe(true);
    expect([0, 1, 3, 39, 41, 42, 48, 49, 51, 52, 60, 100].some(isOneDartFinish)).toBe(false);
  });
});

describe("dartsAtDoubleRange", () => {
  // The spec's worked examples (spec: checkout-percentage).
  it.each<[number, Parameters<typeof dartsAtDoubleRange>[1], number, number]>([
    [80, { kind: "score", score: 60 }, 0, 2],
    [100, { kind: "score", score: 60 }, 0, 2],
    [40, { kind: "score", score: 20 }, 0, 3],
    [18, { kind: "score", score: 10 }, 0, 3],
    [40, { kind: "score", score: 0 }, 0, 3],
    [170, { kind: "score", score: 60 }, 0, 0],
    [32, { kind: "bust" }, 0, 3],
    [100, { kind: "bust" }, 0, 2],
    [40, { kind: "checkout", darts: 1 }, 1, 1],
    [18, { kind: "checkout", darts: 2 }, 1, 2],
    [40, { kind: "checkout", darts: 3 }, 1, 3],
    [80, { kind: "checkout", darts: 2 }, 1, 1],
    [80, { kind: "checkout", darts: 3 }, 1, 2],
    [121, { kind: "checkout", darts: 3 }, 1, 1],
    [170, { kind: "checkout", darts: 3 }, 1, 1],
    [50, { kind: "checkout", darts: 2 }, 1, 2],
    [2, { kind: "checkout", darts: 3 }, 3, 3],
  ])("from %i, %o: %i to %i", (left, visit, min, max) => {
    expect(dartsAtDoubleRange(left, visit)).toEqual({ min, max });
  });

  it("counts a dart at the bull from 50, but not from 25 or 51", () => {
    // 50, scored 0: up to three darts at the bull (or aimed at a split, such as S10 to leave D20). 51 and 25 aren't
    // finishes until a dart leaves one.
    expect(dartsAtDoubleRange(50, { kind: "score", score: 0 })).toEqual({ min: 0, max: 3 });
    expect(dartsAtDoubleRange(25, { kind: "score", score: 0 })).toEqual({ min: 0, max: 0 });
    expect(dartsAtDoubleRange(51, { kind: "score", score: 0 })).toEqual({ min: 0, max: 0 });
  });

  it("doesn't take a dart's result as what it was aimed at: only from 2 is a dart certainly at a double", () => {
    // From 18 a player may aim at S10 to leave D4 and hit T10: a bust with no dart at a double. Or miss the board.
    expect(dartsAtDoubleRange(18, { kind: "bust" })).toEqual({ min: 0, max: 3 });
    expect(dartsAtDoubleRange(18, { kind: "score", score: 0 })).toEqual({ min: 0, max: 3 });
    // From 4, scoring 2 (S1, miss, S1): the S1 from 4 may have been aimed at S2 to leave D1.
    expect(dartsAtDoubleRange(4, { kind: "score", score: 2 })).toEqual({ min: 0, max: 3 });
    // From 2 anything but D1 busts or scores 0, so there's no split: 3 darts of nothing is three misses at D1.
    expect(dartsAtDoubleRange(2, { kind: "score", score: 0 })).toEqual({ min: 3, max: 3 });
    // From 6, a 0 may be a bust (D19 from 6: one dart, aimed at D3 or at a split) or three misses.
    expect(storedVisitRange(6, 0)).toEqual({ min: 0, max: 3 });
  });

  it("has a dart at a double from 170 at most", () => {
    // 170: T20, T20 leaves the bull. 171 and up: more than 50 is left after any two darts.
    expect(dartsAtDoubleRange(170, { kind: "score", score: 120 })).toEqual({ min: 0, max: 1 });
    expect(dartsAtDoubleRange(171, { kind: "score", score: 120 })).toEqual({ min: 0, max: 0 });
  });

  it("is 0 to 0 for a score no three darts make", () => {
    expect(dartsAtDoubleRange(150, { kind: "score", score: 179 })).toEqual({ min: 0, max: 0 });
  });

  it("can't check out with more darts than the visit has, or bust with none left", () => {
    expect(dartsAtDoubleRange(40, { kind: "checkout", darts: 4 })).toEqual({ min: 0, max: 0 });
    expect(dartsAtDoubleRange(40, { kind: "checkout", darts: 0 })).toEqual({ min: 0, max: 0 });
    // From 501 nothing busts in three darts.
    expect(dartsAtDoubleRange(501, { kind: "bust" })).toEqual({ min: 0, max: 0 });
  });

});

/**
 * The same rule, worked out another way for checking: every three darts thrown in turn (the visit ending early on a
 * checkout or a bust), each visit's darts at a double counted, and the fewest and most kept for each outcome.
 */
function reference(left: number): Map<string, { min: number; max: number }> {
  const board = [{ score: 0, double: false }, { score: 25, double: false }, { score: 50, double: true }];
  for (let n = 1; n <= 20; n++) board.push({ score: n, double: false }, { score: 2 * n, double: true }, { score: 3 * n, double: false });
  const finish = (n: number) => n === 50 || (n >= 2 && n <= 40 && n % 2 === 0);
  const ranges = new Map<string, { min: number; max: number }>();
  const note = (outcome: string, certain: number, possible: number) => {
    const range = ranges.get(outcome) ?? { min: Infinity, max: -Infinity };
    ranges.set(outcome, { min: Math.min(range.min, certain), max: Math.max(range.max, possible) });
  };
  for (const first of board) for (const second of board) for (const third of board) {
    let remaining = left;
    let certain = 0;
    let possible = 0;
    let scored = 0;
    const visit = [first, second, third];
    for (let i = 0; i < 3; i++) {
      const before = remaining;
      remaining -= visit[i].score;
      if (finish(before)) {
        possible++;
        // Aimed at a double for certain only from 2 (no split from there), or when it checks out.
        if (before === 2 || (remaining === 0 && visit[i].double)) certain++;
      }
      if (remaining === 0 && visit[i].double) {
        note(`checkout ${i + 1}`, certain, possible);
        break;
      }
      if (remaining < 2) {
        note("bust", certain, possible);
        break;
      }
      scored += visit[i].score;
      if (i === 2) note(`score ${scored}`, certain, possible);
    }
  }
  return ranges;
}

describe("dartsAtDoubleRange, checked against every three darts", () => {
  // The edges: 2 and 3 (a bust is near), odd and even, the bull (50) and either side, 40 and 41, 61 (no one-dart bust
  // from 62 up), the most from which a dart can be at a double (170), and more.
  it.each([2, 3, 4, 18, 25, 40, 41, 49, 50, 52, 61, 62, 101, 170, 171, 501])(
    "from %i, for every score, a bust and every checkout",
    (left) => {
      const expected = reference(left);
      const none = { min: 0, max: 0 };
      for (let score = 0; score <= 180; score++) {
        expect(dartsAtDoubleRange(left, { kind: "score", score }), `scored ${score}`).toEqual(expected.get(`score ${score}`) ?? none);
      }
      expect(dartsAtDoubleRange(left, { kind: "bust" }), "bust").toEqual(expected.get("bust") ?? none);
      for (const darts of [1, 2, 3]) {
        expect(dartsAtDoubleRange(left, { kind: "checkout", darts }), `checkout in ${darts}`).toEqual(expected.get(`checkout ${darts}`) ?? none);
      }
    },
  );
});

describe("storedVisitRange", () => {
  it("is the score's range for a score", () => {
    expect(storedVisitRange(80, 60)).toEqual({ min: 0, max: 2 });
  });

  it("allows a 0 to have been a bust or a score of 0", () => {
    // From 40: a score of 0 or a bust is 0 to 3 (any dart may have been aimed at a split).
    expect(storedVisitRange(40, 0)).toEqual({ min: 0, max: 3 });
    // From 100: a score of 0 is none; a bust is 0 to 2.
    expect(storedVisitRange(100, 0)).toEqual({ min: 0, max: 2 });
    // From 2: a score of 0 is three misses at D1; a bust is 1 to 3 (S1 busts with the first dart).
    expect(storedVisitRange(2, 0)).toEqual({ min: 1, max: 3 });
  });
});

describe("clampToRange", () => {
  it("keeps a count in range and moves one outside to the nearest end", () => {
    expect(clampToRange(2, { min: 1, max: 3 })).toBe(2);
    expect(clampToRange(0, { min: 1, max: 3 })).toBe(1);
    expect(clampToRange(3, { min: 0, max: 2 })).toBe(2);
  });
});

describe("formatCheckoutPercentage", () => {
  it("is the percentage to one place, with the doubles hit over the darts at a double", () => {
    expect(formatCheckoutPercentage(2, 6)).toBe("33.3% (2/6)");
    expect(formatCheckoutPercentage(1, 1)).toBe("100.0% (1/1)");
    expect(formatCheckoutPercentage(0, 4)).toBe("0.0% (0/4)");
  });

  it("is - before any dart at a double", () => {
    expect(formatCheckoutPercentage(0, 0)).toBe("-");
  });
});

describe("botDartsAtDouble", () => {
  const dart = (aim: Target, score: number): Dart => ({
    aim,
    hit: { ring: "single", number: score, score, isDouble: false, label: "" },
  });
  const double = (n: number): Target => ({ ring: "double", number: n });

  it("counts the darts aimed at the double that would have finished", () => {
    // 80: T20 (aimed at T20), then two misses at D10.
    const darts = [dart({ ring: "treble", number: 20 }, 60), dart(double(10), 0), dart(double(10), 0)];
    expect(botDartsAtDouble(80, darts)).toBe(2);
  });

  it("counts the bull from 50, but not a double that wouldn't finish", () => {
    expect(botDartsAtDouble(50, [dart({ ring: "bull" }, 25), dart(double(20), 5)])).toBe(1);
    // Aiming at D20 from 60 is a set-up dart, not one at a double.
    expect(botDartsAtDouble(60, [dart(double(20), 40)])).toBe(0);
  });
});
