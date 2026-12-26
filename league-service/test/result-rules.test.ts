import { describe, expect, it } from 'vitest';
import { MAX_ENTRIES, isCheckout, isFinalScore, resultError } from '../src/result-rules';
import { fixture } from './fakes';

describe('isFinalScore', () => {
  // Every possible score, home first. Those not listed must be refused.
  it.each([
    [1, ['0-1', '1-0']],
    [2, ['0-2', '1-1', '2-0']],
    [11, [6, 7, 8, 9, 10, 11].flatMap((won) => Array.from({ length: 12 - won }, (_, lost) => [`${won}-${lost}`, `${lost}-${won}`])).flat()],
    [12, ['6-6', ...[7, 8, 9, 10, 11, 12].flatMap((won) => Array.from({ length: 13 - won }, (_, lost) => [`${won}-${lost}`, `${lost}-${won}`])).flat()]],
  ])('takes exactly the right scores for a best of %i', (bestOf, valid) => {
    const all = Array.from({ length: (bestOf + 2) ** 2 }, (_, n) => ({ home: Math.floor(n / (bestOf + 2)), away: n % (bestOf + 2) }));
    const accepted = all.filter((score) => isFinalScore(score, bestOf)).map(({ home, away }) => `${home}-${away}`);
    expect(accepted.toSorted()).toEqual(valid.toSorted());
  });
});

describe('isCheckout', () => {
  it('is every score from 2 to 170 but the seven that no three darts take out', () => {
    const refused = Array.from({ length: 173 }, (_, score) => score).filter((score) => !isCheckout(score));
    expect(refused).toEqual([0, 1, 159, 162, 163, 165, 166, 168, 169, 171, 172]);
  });
});

describe('resultError', () => {
  const played = { score: { home: 7, away: 5 }, oneEighties: [], checkouts: [], bestLegs: [] };
  const legs = (count: number) => Array.from({ length: count }, () => ({ teamId: 't1', player: 'Dave', darts: 15 }));

  it('allows a score alone, and players from either team', () => {
    expect(resultError(played, fixture(1), 12)).toBeUndefined();
    const oneEighties = ['t1', 't2'].map((teamId) => ({ teamId, player: 'Dave', count: 1 }));
    expect(resultError({ ...played, oneEighties }, fixture(1), 12)).toBeUndefined();
  });

  it("refuses a score that can't end the match", () => {
    expect(resultError({ ...played, score: { home: 6, away: 5 } }, fixture(1), 12)).toBe("6-5 can't end a best of 12");
  });

  it.each([
    ['a 180', { oneEighties: [{ teamId: 't3', player: 'Dave', count: 1 }] }],
    ['a checkout', { checkouts: [{ teamId: 't3', player: 'Dave', score: 100 }] }],
    ['a leg', { bestLegs: [{ teamId: 't3', player: 'Dave', darts: 15 }] }],
  ])("refuses %s by a team that isn't playing", (_, change) => {
    expect(resultError({ ...played, ...change }, fixture(1), 12)).toBe('A player is in neither team');
  });

  it('allows 40 entries of all kinds together', () => {
    const other = { oneEighties: [{ teamId: 't1', player: 'Dave', count: 1 }], checkouts: [{ teamId: 't1', player: 'Dave', score: 100 }] };
    expect(resultError({ ...played, ...other, bestLegs: legs(MAX_ENTRIES - 2) }, fixture(1), 12)).toBeUndefined();
    expect(resultError({ ...played, ...other, bestLegs: legs(MAX_ENTRIES - 1) }, fixture(1), 12)).toBe('More than 40 entries');
  });
});
