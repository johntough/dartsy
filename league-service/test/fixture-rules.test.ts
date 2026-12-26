import { describe, expect, it } from 'vitest';
import { MAX_FIXTURES, byDate, fixtureError, onlyDatesDiffer } from '../src/fixture-rules';
import { fixture } from './fakes';

const TEAMS = ['t1', 't2', 't3'];

describe('fixtureError', () => {
  it('allows none, a pair meeting twice, and a team twice on one date', () => {
    expect(fixtureError([], TEAMS)).toBeUndefined();
    expect(fixtureError([fixture(1), fixture(2, 't2', 't1'), fixture(3, 't1', 't3')], TEAMS)).toBeUndefined();
  });

  it.each([
    ['a team against itself', [fixture(1), fixture(2, 't1', 't1')], 'Fixture fixture2 has a team against itself'],
    ['a home team not in the division', [fixture(1, 't9', 't1')], 'Fixture fixture1 has a team not in the division'],
    ['an away team not in the division', [fixture(1, 't1', 't9')], 'Fixture fixture1 has a team not in the division'],
    ['two with the same ID', [fixture(1), fixture(1, 't2', 't3')], 'Two fixtures have the same ID'],
  ])('refuses %s', (_, fixtures, error) => {
    expect(fixtureError(fixtures, TEAMS)).toBe(error);
  });

  it('allows 420 and no more', () => {
    const fixtures = Array.from({ length: MAX_FIXTURES + 1 }, (_, index) => fixture(index));
    expect(MAX_FIXTURES).toBe(420);
    expect(fixtureError(fixtures.slice(1), TEAMS)).toBeUndefined();
    expect(fixtureError(fixtures, TEAMS)).toBe('More than 420 fixtures');
  });
});

describe('onlyDatesDiffer', () => {
  const before = [fixture(1), fixture(2, 't2', 't3')];

  it('is true for new dates, in any order', () => {
    expect(onlyDatesDiffer(before, [fixture(2, 't2', 't3', '2027-02-01'), fixture(1)])).toBe(true);
  });

  it.each([
    ['one removed', [fixture(1)]],
    ['one added', [...before, fixture(3)]],
    ['home and away swapped', [fixture(1), fixture(2, 't3', 't2')]],
    ['another ID', [fixture(1), fixture(3, 't2', 't3')]],
  ])('is false for %s', (_, after) => {
    expect(onlyDatesDiffer(before, after)).toBe(false);
  });
});

describe('byDate', () => {
  it('puts the soonest first, keeping the order within a date, and leaves the list given alone', () => {
    const given = [fixture(1, 't1', 't2', '2027-02-01'), fixture(3), fixture(2)];
    expect(byDate(given).map((entry) => entry.fixtureId)).toEqual(['fixture3', 'fixture2', 'fixture1']);
    expect(given[0]!.fixtureId).toBe('fixture1');
  });
});
