import { describe, expect, it } from "vitest";
import { RADIUS, SEGMENTS, type Target, aimPoint, isFinishingTarget, scoreAt, targetLabel, targetScore } from "./board";
import { throwVisit, uniformSkill } from "./bot";
import { sampleLanding } from "./gaussian";
import { BOT_LEVELS, botLevel, skillFor } from "./levels";
import { mulberry32 } from "./rng";
import { simulateLegs } from "./simulate";
import { chooseTarget, dartsToFinish, threeDartFinish, twoDartFinish } from "./strategy";

const BOGEYS = [169, 168, 166, 165, 163, 162, 159];
const label = (t: Target) => targetLabel(t);
const PERFECT = uniformSkill({ x: 0, y: 0 });

describe("board", () => {
  it("scores the bull, outer bull and a miss", () => {
    expect(scoreAt({ x: 0, y: 0 })).toMatchObject({ score: 50, isDouble: true, label: "Bull" });
    expect(scoreAt({ x: 10, y: 0 })).toMatchObject({ score: 25, isDouble: false });
    expect(scoreAt({ x: 0, y: 171 })).toMatchObject({ score: 0, label: "Miss" });
  });

  it("scores each ring straight up the 20", () => {
    expect(scoreAt({ x: 0, y: 50 }).label).toBe("S20");
    expect(scoreAt({ x: 0, y: 103 }).label).toBe("T20");
    expect(scoreAt({ x: 0, y: 130 }).label).toBe("S20");
    expect(scoreAt({ x: 0, y: 166 }).label).toBe("D20");
    expect(scoreAt({ x: 0, y: RADIUS.doubleOuter })).toMatchObject({ label: "D20", score: 40 });
  });

  it("puts every number in its 18° segment", () => {
    SEGMENTS.forEach((number, index) => {
      for (const offset of [-8.9, 0, 8.9]) {
        const radians = ((90 - index * 18 - offset) * Math.PI) / 180;
        expect(scoreAt({ x: 130 * Math.cos(radians), y: 130 * Math.sin(radians) }).number).toBe(number);
      }
    });
    // Neighbours: just right of the 20 is the 1; just left is the 5; straight down is the 3.
    expect(scoreAt({ x: 30, y: 100 }).number).toBe(1);
    expect(scoreAt({ x: -30, y: 100 }).number).toBe(5);
    expect(scoreAt({ x: 0, y: -130 }).number).toBe(3);
  });

  it("aims at the target it names", () => {
    const targets: Target[] = [{ ring: "bull" }, { ring: "outerBull" }];
    for (const number of SEGMENTS) {
      for (const ring of ["single", "double", "treble"] as const) targets.push({ ring, number });
    }
    for (const target of targets) {
      const hit = scoreAt(aimPoint(target));
      expect(hit.label).toBe(targetLabel(target));
      expect(hit.score).toBe(targetScore(target));
    }
  });
});

describe("gaussian", () => {
  it("lands on the aim with no spread", () => {
    expect(sampleLanding({ x: 3, y: 4 }, { x: 0, y: 0 }, mulberry32(1))).toEqual({ x: 3, y: 4 });
  });

  it("is centred on the aim with the given spread on each axis", () => {
    const rng = mulberry32(7);
    const n = 100_000;
    let sx = 0, sy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) {
      const { x, y } = sampleLanding({ x: 10, y: -20 }, { x: 5, y: 8 }, rng);
      sx += x; sy += y; sxx += x * x; syy += y * y;
    }
    const mx = sx / n, my = sy / n;
    expect(mx).toBeCloseTo(10, 1);
    expect(my).toBeCloseTo(-20, 1);
    expect(Math.sqrt(sxx / n - mx * mx)).toBeCloseTo(5, 1);
    expect(Math.sqrt(syy / n - my * my)).toBeCloseTo(8, 1);
  });
});

describe("strategy", () => {
  it("follows the standard chart for well-known finishes", () => {
    expect(threeDartFinish(170)?.map(label)).toEqual(["T20", "T20", "Bull"]);
    expect(threeDartFinish(167)?.map(label)).toEqual(["T20", "T19", "Bull"]);
    expect(twoDartFinish(100)?.map(label)).toEqual(["T20", "D20"]);
    expect(twoDartFinish(81)?.map(label)).toEqual(["T19", "D12"]);
    expect(twoDartFinish(41)?.map(label)).toEqual(["S9", "D16"]);
    expect(label(chooseTarget(32, 1))).toBe("D16");
  });

  it("knows which scores can't be finished in one visit", () => {
    for (let left = 2; left <= 170; left++) {
      expect(dartsToFinish(left) === undefined).toBe(BOGEYS.includes(left));
    }
  });

  it("only offers routes that add up and finish on a double", () => {
    for (let left = 2; left <= 170; left++) {
      for (const route of [twoDartFinish(left), threeDartFinish(left)]) {
        if (!route) continue;
        expect(route.reduce((sum, t) => sum + targetScore(t), 0)).toBe(left);
        expect(isFinishingTarget(route[route.length - 1])).toBe(true);
      }
    }
  });

  it("with no spread, finishes every finish, in the fewest darts unless it passes the bull", () => {
    for (let left = 2; left <= 170; left++) {
      const darts = dartsToFinish(left);
      if (darts === undefined) continue;
      const visit = throwVisit(left, PERFECT, mulberry32(left));
      expect(visit.kind).toBe("checkout");
      // 50 left with a dart to spare is played as a set-up and a double, not at the bull: one dart more.
      const viaBull = left === 50 || twoDartFinish(left)?.[1].ring === "bull";
      expect(visit.darts.length).toBe(viaBull ? darts + 1 : darts);
    }
  });

  it("with no spread, never busts setting up from any score", () => {
    for (let left = 2; left <= 501; left++) {
      for (let dartsLeft = 1; dartsLeft <= 3; dartsLeft++) {
        const target = chooseTarget(left, dartsLeft);
        const leave = left - targetScore(target);
        expect(leave === 0 ? isFinishingTarget(target) : leave >= 2).toBe(true);
      }
    }
  });
});

describe("throwVisit", () => {
  it("scores 180 from 501 with no spread", () => {
    expect(throwVisit(501, PERFECT)).toMatchObject({ kind: "score", score: 180 });
  });

  it("follows the bust rules", () => {
    const rng = mulberry32(42);
    for (let i = 0; i < 20_000; i++) {
      const left = 2 + Math.floor(rng() * 169);
      const visit = throwVisit(left, skillFor(1), rng);
      const total = visit.darts.reduce((sum, d) => sum + d.hit.score, 0);
      const last = visit.darts[visit.darts.length - 1].hit;
      expect(visit.darts.length).toBeLessThanOrEqual(3);
      if (visit.kind === "checkout") {
        expect(total).toBe(left);
        expect(last.isDouble).toBe(true);
        expect(visit.score).toBe(left);
      } else if (visit.kind === "bust") {
        expect(left - total < 0 || left - total === 1 || (left - total === 0 && !last.isDouble)).toBe(true);
      } else {
        expect(visit.darts).toHaveLength(3);
        expect(left - total).toBeGreaterThanOrEqual(2);
        expect(visit.score).toBe(total);
      }
    }
  });
});

describe("levels", () => {
  it("has levels 1 to 10, and no other", () => {
    expect(BOT_LEVELS.map((l) => l.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(() => botLevel(11)).toThrow("No bot level 11");
  });

  // 15,000 simulated legs: under a second normally, but coverage instrumentation makes it several times slower, and on a
  // CI runner that took it past Vitest's 5-second default. Fewer legs would make the tolerances below unreliable.
  it("each level's match average and checkout rate are close to its targets, and harder levels average more", { timeout: 60_000 }, () => {
    let previous = { average: 0 };
    for (const level of BOT_LEVELS) {
      const skill = skillFor(level.level);
      // Against an opponent of the same level, as calibrated.
      const stats = simulateLegs(1500, 501, skill, mulberry32(level.level), skill);
      expect(Math.abs(stats.average - level.targetAverage)).toBeLessThan(3);
      expect(Math.abs(stats.checkoutRate - level.targetCheckout)).toBeLessThan(0.03);
      expect(stats.average).toBeGreaterThan(previous.average);
      previous = stats;
    }
  });

  it("uses the finishing spread only for darts that would finish", () => {
    // Scoring perfectly, never finishing: 180s from 501, and never checks out 40.
    const skill = { scoring: { x: 0, y: 0 }, finishing: { x: 1000, y: 1000 } };
    expect(throwVisit(501, skill, mulberry32(1))).toMatchObject({ kind: "score", score: 180 });
    const rng = mulberry32(2);
    for (let i = 0; i < 100; i++) expect(throwVisit(40, skill, rng).kind).not.toBe("checkout");
  });
});
