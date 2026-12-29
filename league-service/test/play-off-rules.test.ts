import { describe, expect, it } from 'vitest';
import { SavePlayOffRequestSchema } from '../src/league';
import { decidersOf, involving, sideId, splitSide } from '../src/play-off-rules';
import { storedPlayOff } from './fakes';

const won = (home: number, away: number) => ({ score: { home, away }, oneEighties: [], checkouts: [], bestLegs: [] });

describe('play-offs', () => {
  it("have a team's division in its ID", () => {
    expect(sideId(2, 't13')).toBe('2/t13');
    expect(splitSide('2/t13')).toEqual({ division: 2, teamId: 't13' });
  });

  it('are in the division of either team, soonest first', () => {
    const playOffs = [
      storedPlayOff(3, { homeId: '2/t1', date: '2027-05-10' }),
      storedPlayOff(2),
      storedPlayOff(1),
      storedPlayOff(4, { awayId: '3/t1', date: '2027-04-01' }),
    ];
    const ids = (division: number) => involving(playOffs, division).map(({ playOffId }) => playOffId);
    expect([ids(1), ids(2), ids(3), ids(4)]).toEqual([['playoff4', 'playoff1', 'playoff2', 'playoff3'], ['playoff3'], ['playoff4'], []]);
  });

  it("decide a table once they're won, between two of its teams", () => {
    const playOffs = [
      storedPlayOff(1, { result: won(7, 5) }),
      storedPlayOff(2, { result: won(5, 7) }),
      storedPlayOff(3),
      storedPlayOff(4, { homeId: '2/t1', result: won(7, 5) }),
      storedPlayOff(5, { awayId: '2/t1', result: won(7, 5) }),
    ];
    expect(decidersOf(playOffs, 1)).toEqual([
      { winnerId: 't1', loserId: 't2' },
      { winnerId: 't2', loserId: 't1' },
    ]);
    expect(decidersOf(playOffs, 2)).toEqual([]);
  });

  it.each([
    [{}, true],
    [{ bestOf: 12 }, false],
    [{ bestOf: 1 }, true],
    [{ bestOf: 31 }, true],
    [{ bestOf: 33 }, false],
    [{ bestOf: -1 }, false],
    [{ title: ' ' }, false],
    [{ title: 'x'.repeat(41) }, false],
    [{ homeId: 't1' }, false],
    [{ awayId: '11/t1' }, false],
    [{ awayId: '1/t1/' }, false],
    [{ date: '3 May' }, false],
    [{ result: won(7, 5) }, true],
  ])('with %j can be asked for: %s', (change, isAccepted) => {
    const { title, date, bestOf, homeId, awayId, result } = storedPlayOff(1);
    const request = { title, date, bestOf, homeId, awayId, result, expectedChangeId: null, ...change };
    expect(SavePlayOffRequestSchema.safeParse(request).success).toBe(isAccepted);
  });
});
