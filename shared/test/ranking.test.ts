import { describe, expect, it } from 'vitest';
import { groupBy, placeGroups } from '../src/ranking';

describe('placeGroups', () => {
  it('gives those level the same position, and leaves a gap after them', () => {
    const groups = [[{ id: 'a' }], [{ id: 'b' }, { id: 'c' }], [{ id: 'd' }]];
    expect(placeGroups(groups)).toEqual([
      { id: 'a', position: 1, isShared: false },
      { id: 'b', position: 2, isShared: true },
      { id: 'c', position: 2, isShared: true },
      { id: 'd', position: 4, isShared: false },
    ]);
  });
});

describe('groupBy', () => {
  it('puts equal entries together, in order, and leaves the list given alone', () => {
    const given = [3, 1, 3, 2];
    expect(groupBy(given, (a, b) => b - a)).toEqual([[3, 3], [2], [1]]);
    expect(given).toEqual([3, 1, 3, 2]);
    expect(groupBy([], () => 0)).toEqual([]);
  });
});
