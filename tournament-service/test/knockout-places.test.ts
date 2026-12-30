import { describe, expect, it } from 'vitest';
import { ADVANCING, type Advancing, GROUP_COUNTS, type GroupCount, advancingFor } from '../src/group-setup';
import { knockoutPlaces } from '../src/knockout-places';

const SETUPS = GROUP_COUNTS.flatMap((groups) =>
  ADVANCING.filter((advancing) => advancingFor(groups * 8, groups).includes(advancing)).map((advancing): [GroupCount, Advancing] => [groups, advancing]),
);

describe('knockoutPlaces (spec: group-tournaments, D22)', () => {
  it('has the seven setups', () => {
    expect(SETUPS).toEqual([[2, 2], [2, 4], [4, 1], [4, 2], [4, 4], [8, 1], [8, 2]]);
  });

  it.each(SETUPS)('gives every place in %i groups of which %i go through one line, and no first match within a group', (groups, advancing) => {
    const lines = knockoutPlaces(groups, advancing);
    const all = Array.from({ length: groups * advancing }, (_, i) => `${Math.floor(i / advancing)}:${i % advancing}`);
    expect(lines.map(({ group, place }) => `${group}:${place}`).toSorted()).toEqual(all);
    for (let i = 0; i < lines.length; i += 2) expect(lines[i]!.group).not.toBe(lines[i + 1]!.group);
  });

  it.each(SETUPS.filter(([, advancing]) => advancing === 2))('keeps the two from each of %i groups apart until the final', (groups) => {
    const lines = knockoutPlaces(groups, 2);
    const half = (side: 0 | 1) => lines.slice(side * groups, (side + 1) * groups).map(({ group }) => group);
    expect(half(0).toSorted()).toEqual(half(1).toSorted());
    expect(new Set(half(0)).size).toBe(groups);
  });

  it('crosses groups 1 and 3, and 2 and 4', () => {
    expect(knockoutPlaces(4, 2).map(({ group, place }) => `${group + 1}:${place + 1}`)).toEqual(['1:1', '3:2', '2:1', '4:2', '3:1', '1:2', '4:1', '2:2']);
  });
});
