import { describe, expect, it } from 'vitest';
import { MAX_PLAYERS, MIN_PLAYERS, bracketSize, makeDraw, seedTemplate } from '../src/tournament-draw';
import { fixedRng } from './fakes';

const names = (count: number) => Array.from({ length: count }, (_, i) => `P${i + 1}`);

/** A seeded RNG (mulberry32), so the property tests are random but repeatable. */
function seeded(seed: number) {
  let state = seed;
  return (maxExclusive: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * maxExclusive);
  };
}

describe('bracketSize', () => {
  it.each([
    [2, 2],
    [3, 4],
    [4, 4],
    [5, 8],
    [8, 8],
    [9, 16],
    [257, 512],
    [512, 512],
  ])('%i players need %i lines', (players, size) => {
    expect(bracketSize(players)).toBe(size);
  });

  it('allows 4 to 512 players', () => {
    expect([MIN_PLAYERS, MAX_PLAYERS]).toEqual([4, 512]);
  });
});

describe('seedTemplate', () => {
  it.each([
    [2, [1, 2]],
    [4, [1, 4, 2, 3]],
    [8, [1, 8, 4, 5, 2, 7, 3, 6]],
    [16, [1, 16, 8, 9, 4, 13, 5, 12, 2, 15, 7, 10, 3, 14, 6, 11]],
  ])('for %i lines is the standard seeding', (size, template) => {
    expect(seedTemplate(size)).toEqual(template);
  });

  it('puts line s against line P + 1 - s in round 1, for every size up to 512', () => {
    for (let size = 2; size <= 512; size *= 2) {
      const template = seedTemplate(size);
      expect(template).toHaveLength(size);
      for (let m = 0; m < size / 2; m++) {
        expect(template[2 * m]! + template[2 * m + 1]!).toBe(size + 1);
      }
    }
  });
});

describe('makeDraw', () => {
  it('places byes on the template numbers above N, against seeds 1 to B', () => {
    // 5 players: 8 lines, 3 byes on numbers 6, 7 and 8 (template 1 8 4 5 2 7 3 6).
    expect(makeDraw(names(5), fixedRng(0, 0, 0, 0))).toEqual([
      expect.any(String),
      null,
      expect.any(String),
      expect.any(String),
      expect.any(String),
      null,
      expect.any(String),
      null,
    ]);
  });

  it('shuffles with Fisher-Yates: each step swaps the last unshuffled name with the one rng picks', () => {
    // [P1 P2 P3 P4]: i=3 swaps with 1 -> [P1 P4 P3 P2]; i=2 with 0 -> [P3 P4 P1 P2]; i=1 with 1 -> unchanged.
    expect(makeDraw(names(4), fixedRng(1, 0, 1))).toEqual(['P3', 'P4', 'P1', 'P2']);
  });

  it('asks rng for an index below i + 1 at each step, from the last name down', () => {
    const asked: number[] = [];
    makeDraw(names(5), (max) => {
      asked.push(max);
      return 0;
    });
    expect(asked).toEqual([5, 4, 3, 2]);
  });

  it('keeps the order with an rng that always picks the name itself', () => {
    let step = 3;
    expect(makeDraw(names(4), () => step--)).toEqual(['P1', 'P2', 'P3', 'P4']);
  });

  it("doesn't change the names it's given", () => {
    const given = names(4);
    makeDraw(given, fixedRng(1, 0, 1));
    expect(given).toEqual(names(4));
  });

  describe('for every N from 4 to 512', () => {
    const counts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => i + MIN_PLAYERS);

    it('has P lines, P - N byes, and every name exactly once', () => {
      for (const n of counts) {
        const draw = makeDraw(names(n), seeded(n));
        expect(draw).toHaveLength(bracketSize(n));
        expect(draw.filter((line) => line === null)).toHaveLength(bracketSize(n) - n);
        expect(draw.filter((line) => line !== null).sort()).toEqual(names(n).sort());
      }
    });

    it('never puts a bye against a bye', () => {
      for (const n of counts) {
        const draw = makeDraw(names(n), seeded(n));
        for (let m = 0; m < draw.length / 2; m++) {
          expect(draw[2 * m] === null && draw[2 * m + 1] === null).toBe(false);
        }
      }
    });

    it('splits the byes in every part of the bracket between its two halves as evenly as possible', () => {
      const byes = (lines: (string | null)[]) => lines.filter((line) => line === null).length;
      for (const n of counts) {
        const draw = makeDraw(names(n), seeded(n));
        for (let part = draw.length; part >= 4; part /= 2) {
          for (let start = 0; start < draw.length; start += part) {
            const top = byes(draw.slice(start, start + part / 2));
            const bottom = byes(draw.slice(start + part / 2, start + part));
            expect(Math.abs(top - bottom), `N=${n}, lines ${start}-${start + part - 1}`).toBeLessThanOrEqual(1);
          }
        }
      }
    });

    it('puts the byes in the same places whatever the randomness', () => {
      for (const n of counts) {
        const where = (seed: number) => makeDraw(names(n), seeded(seed)).map((line) => line === null);
        expect(where(1)).toEqual(where(2));
      }
    });
  });
});
