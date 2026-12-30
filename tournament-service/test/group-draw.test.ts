import { describe, expect, it } from 'vitest';
import { type Fixture, ORDER_OF_PLAY, dealGroups } from '../src/group-draw';
import { groupCountsFor } from '../src/group-setup';
import { seededRng } from './seeded-rng';

const names = (count: number) => Array.from({ length: count }, (_, i) => `P${i + 1}`);

describe('dealGroups', () => {
  it('puts every player in one group, the first ones a player bigger, for every number that can play', () => {
    for (let count = 8; count <= 48; count++) {
      for (const groupCount of groupCountsFor(count)) {
        const groups = dealGroups(names(count), groupCount, seededRng(count));
        const sizes = groups.map((group) => group.length);
        expect(groups.flat().toSorted()).toEqual(names(count).toSorted());
        expect(sizes).toEqual(sizes.toSorted((a, b) => b - a));
        expect(sizes[0]! - sizes.at(-1)!).toBe(count % groupCount === 0 ? 0 : 1);
        expect(sizes).toHaveLength(groupCount);
      }
    }
  });

  it('deals in turn from the shuffled names', () => {
    // The rng that leaves names in order.
    expect(dealGroups(names(9), 2, (max) => max - 1)).toEqual([['P1', 'P3', 'P5', 'P7', 'P9'], ['P2', 'P4', 'P6', 'P8']]);
    expect(dealGroups(names(9), 2, () => 0)).not.toEqual(dealGroups(names(9), 2, (max) => max - 1));
  });
});

describe('ORDER_OF_PLAY', () => {
  /** Size, matches, times someone plays twice running, times the marker plays next, fewest and most matches marked. */
  it.each([
    [3, 3, 2, 2, 1, 1],
    [4, 6, 2, 3, 1, 2],
    [5, 10, 0, 0, 1, 3],
    [6, 15, 0, 0, 2, 3],
    [7, 21, 0, 0, 3, 3],
    [8, 28, 0, 0, 3, 4],
  ])("a group of %i's %i matches are as the spec has them", (size, count, twice, markerNext, fewest, most) => {
    const order = ORDER_OF_PLAY[size]!;
    const players = Array.from({ length: size }, (_, i) => i);
    const pairs = order.map(([top, bottom]) => [top, bottom].toSorted().join());
    expect(order).toHaveLength(count);
    // Every pair of two different players, once each.
    expect(new Set(pairs).size).toBe(count);
    for (const [top, bottom, marker] of order) {
      expect(new Set([top, bottom, marker]).size).toBe(3);
      expect(players).toEqual(expect.arrayContaining([top, bottom, marker]));
    }

    const next = (i: number): Fixture | readonly [] => order[i + 1] ?? [];
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    expect(sum(order.map(([top, bottom], i) => next(i).slice(0, 2).filter((player) => player === top || player === bottom).length))).toBe(twice);
    expect(order.filter(([, , marker], i) => next(i).slice(0, 2).includes(marker))).toHaveLength(markerNext);
    const marked = players.map((player) => order.filter(([, , marker]) => marker === player).length);
    expect(Math.min(...marked)).toBeGreaterThanOrEqual(fewest);
    expect(Math.max(...marked)).toBeLessThanOrEqual(most);
  });
});
