import { describe, expect, it } from 'vitest';
import { isVoid, ranked } from '../src/removal-rules';

const TEAMS = [{ teamId: 't1' }, { teamId: 't2' }, { teamId: 't3', removal: 'void' as const }, { teamId: 't4', removal: 'keep' as const }];

describe('isVoid', () => {
  it.each([
    ['two teams still in it', 't1', 't2', false, false],
    ['a removed home team, played', 't3', 't1', true, true],
    ['a removed away team, played', 't1', 't3', true, true],
    ['a removed team, unplayed', 't3', 't1', false, true],
    ['one whose results are kept, played', 't4', 't1', true, false],
    ['one whose results are kept, unplayed', 't1', 't4', false, true],
    ['one of each, played', 't4', 't3', true, true],
  ])('is right for %s', (_, homeId, awayId, isPlayed, expected) => {
    expect(isVoid({ homeId, awayId }, TEAMS, isPlayed)).toBe(expected);
  });
});

it('ranks all but a team whose results are void', () => {
  expect(ranked(TEAMS).map(({ teamId }) => teamId)).toEqual(['t1', 't2', 't4']);
});
