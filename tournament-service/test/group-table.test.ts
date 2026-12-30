import { describe, expect, it } from 'vitest';
import { type Group, groupTable, levelSeats } from '../src/group-table';
import { type Result, toMatch } from '../src/tournament-bracket';

const NAMES = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve'];
/** A group in seats 10 up, from its results: [top, bottom, result], by place in the group. */
const groupOf = (size: number, ...played: [number, number, Result | null][]): Group => ({
  name: 'Group 1',
  seats: NAMES.slice(0, size).map((name, i) => ({ seat: 10 + i, name })),
  matches: played.map(([top, bottom, result], i) => ({
    match: toMatch(i, NAMES[top]!, NAMES[bottom]!, result),
    top: 10 + top,
    bottom: 10 + bottom,
  })),
});
const won = (legs = 0): Result => ({ top: 2, bottom: legs });
const lost = (legs = 0): Result => ({ top: legs, bottom: 2 });
/** Each row as "position name", with "=" if it's shared, and "*" if it goes through. */
const order = (group: Group, advancing = 2) =>
  groupTable(group, 3, advancing).map((row) => `${row.position}${row.isShared ? '=' : ''} ${row.name}${row.isThrough ? '*' : ''}`);
const level = (group: Group, advancing = 2) => levelSeats(group, groupTable(group, 3, advancing), advancing);

describe('groupTable (spec: group-tournaments, D10, D11, D14)', () => {
  it('has everyone level, and nobody through, before a match is played', () => {
    const group = groupOf(3, [0, 1, null]);
    expect(order(group)).toEqual(['1= Ann', '1= Bob', '1= Cat']);
    expect(level(group)).toEqual([]);
  });

  it('gives 2 points for a win and counts legs, from finished matches only', () => {
    const table = groupTable(groupOf(3, [0, 1, won(1)], [1, 2, won()], [0, 2, null]), 3, 1);
    expect(table).toEqual([
      { seat: 11, name: 'Bob', position: 1, isShared: false, played: 2, won: 1, lost: 1, legDifference: 1, points: 2, isThrough: true },
      { seat: 10, name: 'Ann', position: 2, isShared: false, played: 1, won: 1, lost: 0, legDifference: 1, points: 2, isThrough: false },
      { seat: 12, name: 'Cat', position: 3, isShared: false, played: 1, won: 0, lost: 1, legDifference: -2, points: 0, isThrough: false },
    ].map((row, i) => (i < 2 ? { ...row, ...headToHead[i] } : row)));
  });

  it('counts a walkover as all the legs to nil, for either player', () => {
    const legs = (result: Result, bestOf: number) => groupTable(groupOf(3, [0, 1, result]), bestOf, 1).map((row) => `${row.name} ${row.legDifference}`);
    expect(legs({ walkover: 'top' }, 3)).toEqual(['Ann 2', 'Cat 0', 'Bob -2']);
    expect(legs({ walkover: 'bottom' }, 5)).toEqual(['Bob 3', 'Cat 0', 'Ann -3']);
  });

  it('puts leg difference before head to head', () => {
    // Ann and Bob have 2 wins each; Bob beat Ann, but Ann lost fewer legs.
    const group = groupOf(4, [0, 1, lost(1)], [0, 2, won()], [0, 3, won()], [1, 2, won(1)], [1, 3, lost()], [2, 3, won()]);
    expect(order(group)).toEqual(['1 Ann*', '2 Bob*', '3 Cat', '4 Dan']);
  });
});

/** Ann beat Bob, and they're level on points and legs. */
const headToHead = [
  { seat: 10, name: 'Ann', played: 1, won: 1, lost: 0 },
  { seat: 11, name: 'Bob', played: 2, won: 1, lost: 1 },
];

describe('levelSeats (D35, D36)', () => {
  const circle: [number, number, Result][] = [[0, 1, won()], [1, 2, won()], [2, 0, won()]];

  it('are those nothing separates for a place that goes through', () => {
    const group = groupOf(3, ...circle);
    expect(order(group)).toEqual(['1= Ann', '1= Bob', '1= Cat']);
    expect(level(group)).toEqual([[10, 11, 12]]);
  });

  it('count even if they all go through, as they get different opponents', () => {
    const group = groupOf(4, ...circle, [0, 3, won()], [1, 3, won()], [2, 3, won()]);
    expect(order(group, 3)).toEqual(['1= Ann*', '1= Bob*', '1= Cat*', '4 Dan']);
    expect(level(group, 3)).toEqual([[10, 11, 12]]);
  });

  it("don't matter below the places that go through", () => {
    const group = groupOf(4, ...circle, [3, 0, won()], [3, 1, won()], [3, 2, won()]);
    expect(order(group, 1)).toEqual(['1 Dan*', '2= Ann', '2= Bob', '2= Cat']);
    expect(level(group, 1)).toEqual([]);
    // Across them, they do: and none of the three is through yet.
    expect(order(group, 2)).toEqual(['1 Dan*', '2= Ann', '2= Bob', '2= Cat']);
    expect(level(group, 2)).toEqual([[10, 11, 12]]);
  });

  it('wait for every match', () => {
    expect(level(groupOf(4, ...circle, [0, 3, null]))).toEqual([]);
  });
});
