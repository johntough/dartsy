import { describe, expect, it } from 'vitest';
import type { Advancing, GroupStage } from '../src/group-setup';
import { type Group, averageSeats, groupTable, isSameSeats, levelSeats } from '../src/group-table';
import { type Result, toMatch } from '../src/tournament-bracket';

const NAMES = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve'];
/** A group in seats 10 up, from its results: [top, bottom, result], by place in the group. */
const groupOf = (size: number, ...played: [number, number, Result | null][]): Group => ({
  name: 'Group 1',
  seats: NAMES.slice(0, size).map((name, i) => ({ seat: 10 + i, name })),
  removed: [],
  matches: played.map(([top, bottom, result], i) => ({
    match: toMatch(i, NAMES[top]!, NAMES[bottom]!, result),
    top: 10 + top,
    bottom: 10 + bottom,
    marker: 0,
  })),
});
const rules = (advancing: number, bestOf = 3, change: Partial<GroupStage> = {}) =>
  ({ bestOf, advancing: advancing as Advancing, totals: {}, bulls: [], ...change });
const won = (legs = 0): Result => ({ top: 2, bottom: legs });
const lost = (legs = 0): Result => ({ top: legs, bottom: 2 });
/** Each row as "position name", with "=" if it's shared, and "*" if it goes through. */
const order = (group: Group, advancing = 2, change: Partial<GroupStage> = {}) =>
  groupTable(group, rules(advancing, 3, change)).map((row) => `${row.position}${row.isShared ? '=' : ''} ${row.name}${row.isThrough ? '*' : ''}`);
const level = (group: Group, advancing = 2, change: Partial<GroupStage> = {}) =>
  levelSeats(group, groupTable(group, rules(advancing, 3, change)), advancing);

describe('groupTable (spec: group-tournaments, D10, D11, D14)', () => {
  it('has everyone level, and nobody through, before a match is played', () => {
    const group = groupOf(3, [0, 1, null]);
    expect(order(group)).toEqual(['1= Ann', '1= Bob', '1= Cat']);
    expect(level(group)).toEqual([]);
  });

  it('gives 2 points for a win and counts legs, from finished matches only', () => {
    const table = groupTable(groupOf(3, [0, 1, won(1)], [1, 2, won()], [0, 2, null]), rules(1));
    expect(table).toEqual([
      { seat: 11, name: 'Bob', position: 1, isShared: false, played: 2, won: 1, lost: 1, legDifference: 1, points: 2, average: null, isByBull: false, isThrough: true },
      { seat: 10, name: 'Ann', position: 2, isShared: false, played: 1, won: 1, lost: 0, legDifference: 1, points: 2, average: null, isByBull: false, isThrough: false },
      { seat: 12, name: 'Cat', position: 3, isShared: false, played: 1, won: 0, lost: 1, legDifference: -2, points: 0, average: null, isByBull: false, isThrough: false },
    ].map((row, i) => (i < 2 ? { ...row, ...headToHead[i] } : row)));
  });

  it('counts a walkover as all the legs to nil, for either player', () => {
    const legs = (result: Result, bestOf: number) => groupTable(groupOf(3, [0, 1, result]), rules(1, bestOf)).map((row) => `${row.name} ${row.legDifference}`);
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

describe('3-dart averages (D12, D13)', () => {
  const circle: [number, number, Result][] = [[0, 1, won()], [1, 2, won()], [2, 0, won()]];
  const averages = (group: Group, totals: GroupStage['totals']) =>
    Object.fromEntries(groupTable(group, rules(2, 3, { totals })).map(({ name, average }) => [name, average]));

  it('are over every dart in the matches a board scored, to 2 decimal places', () => {
    const totals = { 0: { top: [1002, 60], bottom: [800, 61] }, 2: { top: [900, 63], bottom: [501, 24] } } satisfies GroupStage['totals'];
    expect(averages(groupOf(4, ...circle), totals)).toEqual({ Ann: 53.68, Bob: 39.34, Cat: 42.86, Dan: null });
  });

  it("don't count a match that's void, nor one without a dart", () => {
    const group = groupOf(3, ...circle);
    group.matches[0]!.match = { ...group.matches[0]!.match, result: null, winner: null, state: 'void' };
    expect(averages(group, { 0: { top: [501, 9], bottom: [60, 6] }, 1: { top: [0, 0], bottom: [60, 3] } })).toEqual({ Ann: null, Bob: null, Cat: 60 });
  });

  it('separate those still level, if they all have one', () => {
    const all = { 0: { top: [90, 6], bottom: [80, 6] }, 1: { top: [80, 6], bottom: [100, 6] } } satisfies GroupStage['totals'];
    expect(order(groupOf(3, ...circle), 2, { totals: all })).toEqual(['1 Cat*', '2 Ann*', '3 Bob']);
    expect(level(groupOf(3, ...circle), 2, { totals: all })).toEqual([]);
    expect(order(groupOf(3, ...circle), 2, { totals: { 0: all[0] } })).toEqual(['1= Ann', '1= Bob', '1= Cat']);
    // The same to 2 decimal places: 3 times 100/6, and 3 times 50001/3000.
    const close = { 0: { top: [100, 6], bottom: [10, 6] }, 1: { top: [10, 6], bottom: [50001, 3000] } } satisfies GroupStage['totals'];
    expect(order(groupOf(3, ...circle), 2, { totals: close })).toEqual(['1= Ann*', '1= Cat*', '3 Bob']);
  });

  it('say who they separated, best first, once every match is played', () => {
    const separated = (group: Group, change: Partial<GroupStage>) => averageSeats(group, groupTable(group, rules(2, 3, change)), rules(2, 3, change));
    const all = { 0: { top: [90, 6], bottom: [80, 6] }, 1: { top: [80, 6], bottom: [100, 6] } } satisfies GroupStage['totals'];
    // Dan lost to them all, so was never level.
    const beatDan: [number, number, Result][] = [[0, 3, won()], [1, 3, won()], [2, 3, won()]];
    expect(separated(groupOf(4, ...circle, ...beatDan), { totals: all })).toEqual([[12, 10, 11]]);
    // As level as they'll be, but for their matches with Dan.
    expect(separated(groupOf(4, ...circle, [0, 3, null], [1, 3, null], [2, 3, null]), { totals: all })).toEqual([]);
    // Not all of them have one.
    expect(separated(groupOf(3, ...circle), { totals: { 0: all[0] } })).toEqual([]);
    // Two are still level, then separated by the bull.
    const close = { 0: { top: [100, 6], bottom: [10, 6] }, 1: { top: [10, 6], bottom: [100, 6] } } satisfies GroupStage['totals'];
    expect(separated(groupOf(3, ...circle), { totals: close, bulls: [[12, 10]] })).toEqual([[12, 10, 11]]);
    // The same average for all, which separates nobody.
    const same = { 0: { top: [60, 3], bottom: [60, 3] }, 1: { top: [60, 3], bottom: [60, 3] } } satisfies GroupStage['totals'];
    expect(separated(groupOf(3, ...circle), { totals: same })).toEqual([]);
    // Head to head separates two.
    expect(separated(groupOf(2, [0, 1, won()]), { totals: { 0: all[0] } })).toEqual([]);
  });

  it('never put anyone above someone with more points or legs', () => {
    const totals = { 0: { top: [10, 3], bottom: [180, 3] } } satisfies GroupStage['totals'];
    expect(order(groupOf(2, [0, 1, won()]), 1, { totals })).toEqual(['1 Ann*', '2 Bob']);
  });
});

describe('nearest the bull (D35)', () => {
  const circle: [number, number, Result][] = [[0, 1, won()], [1, 2, won()], [2, 0, won()]];

  it('puts those who were level in the order they finished, and says so', () => {
    const bulls = [[12, 10, 11]];
    const table = groupTable(groupOf(4, ...circle, [0, 3, won()], [1, 3, won()], [2, 3, won()]), rules(2, 3, { bulls }));
    expect(table.map(({ name, position, isShared, isByBull, isThrough }) => [name, position, isShared, isByBull, isThrough])).toEqual([
      ['Cat', 1, false, true, true],
      ['Ann', 2, false, true, true],
      ['Bob', 3, false, true, false],
      ['Dan', 4, false, false, false],
    ]);
    expect(level(groupOf(3, ...circle), 2, { bulls })).toEqual([]);
  });

  it('counts only for exactly those who are level', () => {
    for (const bull of [[10, 11], [10, 11, 13], [10, 11, 12, 13]]) {
      expect(level(groupOf(3, ...circle), 2, { bulls: [bull] })).toEqual([[10, 11, 12]]);
    }
    expect(isSameSeats([1, 1], [1, 2])).toBe(false);
    expect(isSameSeats([2, 1], [1, 2])).toBe(true);
    expect(isSameSeats([1], [1, 1])).toBe(false);
  });
});
