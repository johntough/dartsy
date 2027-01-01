import { describe, expect, it } from 'vitest';
import { type GroupSettings, advancingFor, fits, groupCountsFor, knockoutSize, planFor } from '../src/group-setup';

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('what fits (spec: group-tournaments)', () => {
  it.each([
    [range(8, 11), [2]],
    [[12], [2, 4]],
    [range(13, 16), [2, 4]],
    [range(17, 23), [4]],
    [[24], [4, 8]],
    [range(25, 32), [4, 8]],
    [range(33, 48), [8]],
  ])('%j players can be in %j groups', (players, counts) => {
    for (const count of players) expect(groupCountsFor(count), `${count} players`).toEqual(counts);
  });

  it('offers no groups for fewer than 8 or more than 48', () => {
    expect([7, 8, 48, 49].map(groupCountsFor)).toEqual([[], [2], [8], []]);
  });

  it.each([
    [8, 2, [2]],
    [9, 2, [2]],
    [10, 2, [2, 4]],
    [12, 4, [1, 2]],
    [19, 4, [1, 2]],
    [20, 4, [1, 2, 4]],
    [24, 8, [1, 2]],
    [48, 8, [1, 2]],
  ] as const)('%i players in %i groups can send %j through from each', (players, groups, advancing) => {
    expect(advancingFor(players, groups)).toEqual(advancing);
  });

  it('is only what is offered, up to the maximum', () => {
    const settings: GroupSettings = { maxPlayers: 24, groupCount: 4, advancing: 2, bestOf: 3 };
    expect([12, 24].map((players) => fits(players, settings))).toEqual([true, true]);
    expect([11, 25].map((players) => fits(players, settings))).toEqual([false, false]);
    expect(fits(19, { ...settings, advancing: 4 })).toBe(false);
    expect(fits(20, { ...settings, advancing: 4 })).toBe(true);
    expect(fits(24, { ...settings, groupCount: 2 })).toBe(false);
  });

  it('plans for the groups chosen, or the default for as many as there are; and for the most until there are enough', () => {
    const settings: GroupSettings = { maxPlayers: 24, groupCount: 4, advancing: 1, bestOf: 3 };
    expect([0, 7, 12, 24].map((players) => planFor(players, settings))).toEqual(Array(4).fill({ groupCount: 4, advancing: 1 }));
    expect([8, 11].map((players) => planFor(players, settings))).toEqual(Array(2).fill({ groupCount: 2, advancing: 2 }));
    const impossible = { ...settings, maxPlayers: 48, groupCount: 2, advancing: 1 } as const;
    expect([8, 12, 13, 24, 25, 48, 0].map((players) => planFor(players, impossible).groupCount)).toEqual([2, 2, 4, 4, 8, 8, 8]);
  });

  it('makes a knockout of everyone who goes through', () => {
    expect(knockoutSize({ groupCount: 4, advancing: 2 })).toBe(8);
  });
});
