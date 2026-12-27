import { describe, expect, it } from 'vitest';
import type { MatchResult } from '../src/result-rules';
import { divisionStats } from '../src/stats';

const result = (change: Partial<MatchResult>): MatchResult => ({
  score: { home: 7, away: 5 },
  oneEighties: [],
  checkouts: [],
  bestLegs: [],
  ...change,
});

describe('divisionStats', () => {
  it('is empty before any result', () => {
    expect(divisionStats([])).toEqual({ most180s: [], highestCheckouts: [], bestLegs: [] });
  });

  it("adds up each player's 180s, whatever the capitals, keeping the same name in two teams apart", () => {
    const stats = divisionStats([
      result({ oneEighties: [{ teamId: 't1', player: 'Dave S', count: 2 }, { teamId: 't2', player: 'Dave S', count: 1 }] }),
      result({ oneEighties: [{ teamId: 't1', player: 'DAVE S', count: 1 }, { teamId: 't2', player: 'Ann', count: 1 }] }),
    ]);
    expect(stats.most180s).toEqual([
      { teamId: 't1', player: 'Dave S', count: 3, position: 1, isShared: false },
      { teamId: 't2', player: 'Ann', count: 1, position: 2, isShared: true },
      { teamId: 't2', player: 'Dave S', count: 1, position: 2, isShared: true },
    ]);
  });

  it('keeps names that only look alike in capitals apart', () => {
    const oneEighties = ['Weiß', 'Weiss'].map((player) => ({ teamId: 't1', player, count: 1 }));
    expect(divisionStats([result({ oneEighties })]).most180s).toHaveLength(2);
  });

  it("lists each player's highest checkout, highest first, and best leg, fewest darts first", () => {
    const by = (player: string, teamId = 't1') => ({ teamId, player });
    const stats = divisionStats([
      result({
        checkouts: [{ ...by('Dave'), score: 101 }, { ...by('Zoe'), score: 170 }],
        bestLegs: [{ ...by('Zoe'), darts: 15 }, { ...by('Dave'), darts: 18 }],
      }),
      result({
        checkouts: [{ ...by('Bob'), score: 170 }, { ...by('DAVE'), score: 120 }, { ...by('Zoe'), score: 100 }, { ...by('Dave', 't2'), score: 101 }],
        bestLegs: [{ ...by('dave'), darts: 12 }, { ...by('Zoe'), darts: 17 }],
      }),
    ]);
    expect(stats.highestCheckouts).toEqual([
      { ...by('Bob'), score: 170, position: 1, isShared: true },
      { ...by('Zoe'), score: 170, position: 1, isShared: true },
      { ...by('Dave'), score: 120, position: 3, isShared: false },
      { ...by('Dave', 't2'), score: 101, position: 4, isShared: false },
    ]);
    expect(stats.bestLegs).toEqual([
      { ...by('Dave'), darts: 12, position: 1, isShared: false },
      { ...by('Zoe'), darts: 15, position: 2, isShared: false },
    ]);
  });
});
