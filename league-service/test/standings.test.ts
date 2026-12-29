import { describe, expect, it } from 'vitest';
import { type Decider, type PlayedMatch, standings } from '../src/standings';

const POINTS = { win: 3, draw: 1 };
/** Teams with their ID for a name. */
const teams = (ids: string) => [...ids].map((teamId) => ({ teamId, name: teamId }));
/** "A 7-5 B, B 6-6 C" */
const matches = (text: string): PlayedMatch[] =>
  text.split(', ').map((match) => {
    const [, homeId, home, away, awayId] = /^(\w) (\d+)-(\d+) (\w)$/.exec(match)!;
    return { homeId: homeId!, awayId: awayId!, score: { home: Number(home), away: Number(away) } };
  });
/** "1 A, 2= B, 2= C" */
const order = (ids: string, played: PlayedMatch[], points: { win: number; draw: number | null } = POINTS, playOffs: Decider[] = []) =>
  standings(teams(ids), played, points, playOffs)
    .map(({ position, isShared, teamId }) => `${position}${isShared ? '=' : ''} ${teamId}`)
    .join(', ');

describe('standings', () => {
  it('lists every team before any match, sharing the top, A to Z by name', () => {
    const rows = standings([{ teamId: 't1', name: 'Swan' }, { teamId: 't2', name: 'crown' }, { teamId: 't3', name: 'Élan' }], [], POINTS);
    expect(rows.map((row) => row.teamId)).toEqual(['t2', 't3', 't1']);
    expect(rows[0]).toEqual({
      teamId: 't2',
      position: 1,
      isShared: true,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      gamesFor: 0,
      gamesAgainst: 0,
      gamesDifference: 0,
      points: 0,
    });
  });

  it('adds up matches at home and away, won, drawn and lost', () => {
    const rows = standings(teams('ABC'), matches('A 7-5 B, B 6-6 A, C 8-4 A'), POINTS);
    expect(rows.find((row) => row.teamId === 'A')).toMatchObject({
      played: 3, won: 1, drawn: 1, lost: 1, gamesFor: 17, gamesAgainst: 19, gamesDifference: -2, points: 4,
    });
  });

  it("uses the league's points, and none for a draw when there can't be one", () => {
    const played = matches('A 7-5 B, A 6-6 B');
    expect(standings(teams('AB'), played, { win: 2, draw: 0 })[0]!.points).toBe(2);
    expect(standings(teams('AB'), played, { win: 10, draw: 5 })[0]!.points).toBe(15);
    expect(standings(teams('AB'), played, { win: 2, draw: null })[0]!.points).toBe(2);
  });

  it('puts points before games difference', () => {
    // B has two narrow wins, A one big one.
    expect(order('ABCD', matches('A 12-0 C, B 7-5 C, B 7-5 D'))).toBe('1 B, 2 A, 3 D, 4 C');
  });

  it('separates two level teams by games difference, then by the match between them', () => {
    expect(order('ABCD', matches('A 7-5 C, B 8-4 D'))).toBe('1 B, 2 A, 3 C, 4 D');
    // A and B both have 3 points and a difference of 0; B won when they met.
    expect(order('ABCD', matches('B 7-5 A, A 7-5 C, D 7-5 B'))).toBe('1 D, 2 B, 3 A, 4 C');
  });

  it('separates them by games difference in their own matches, when those give equal points', () => {
    // One win each between A and B, but A's was bigger. The matches with C bring both to 6 points and a difference of 5.
    expect(order('ABC', matches('A 9-3 B, B 7-5 A, A 7-6 C, B 10-1 C'))).toBe('1 A, 2 B, 3 C');
  });

  it('repeats among those still level, counting only the matches between them', () => {
    // Overall, A, B and C all have 6 points and a difference of 6. Between the three, each won once: C is +4, and A and B
    // are -2 and still level. Between those two alone, B won.
    const played = matches('B 8-4 A, A 7-5 C, C 9-3 B, A 10-2 D, B 10-2 D, C 7-5 D');
    const table = standings(teams('ABCD'), played, POINTS);
    expect(table.slice(0, 3).map((row) => [row.points, row.gamesDifference])).toEqual([[6, 6], [6, 6], [6, 6]]);
    expect(order('ABCD', played)).toBe('1 C, 2 B, 3 A, 4 D');
  });

  it('gives teams that nothing separates the same position, and the next team the one after them all', () => {
    expect(order('CBAD', matches('A 7-5 B, B 7-5 C, C 7-5 A, D 5-7 A, D 5-7 B, D 5-7 C'))).toBe('1= A, 1= B, 1= C, 4 D');
  });

  it('ignores a play-off with a team that has been removed since (D50)', () => {
    const table = standings(teams('AB'), [], POINTS);
    for (const [winnerId, loserId] of [['X', 'Y'], ['X', 'A'], ['A', 'X']] as const) {
      expect(standings(teams('AB'), [], POINTS, [{ winnerId, loserId }])).toEqual(table);
    }
  });

  describe('with play-offs (D48)', () => {
    /** "A B" is A beating B. */
    const decided = (ids: string, played: string, ...playOffs: string[]) =>
      order(ids, matches(played), POINTS, playOffs.map((pair) => ({ winnerId: pair[0]!, loserId: pair[2]! })));
    // Level on points: B first on games difference, then C, then A. D has none.
    const LEVEL = 'B 10-2 D, C 9-3 D, A 7-5 D';

    it('puts the winner just above the loser, ahead of games difference, and moves nobody else past another', () => {
      expect(decided('ABCD', LEVEL)).toBe('1 B, 2 C, 3 A, 4 D');
      expect(decided('ABCD', LEVEL, 'A B')).toBe('1 A, 2 B, 3 C, 4 D');
      expect(decided('ABCD', LEVEL, 'A C')).toBe('1 B, 2 A, 3 C, 4 D');
    });

    it('changes nothing if the winner is above already, or the two are not level on points', () => {
      expect(decided('ABCD', LEVEL, 'B A')).toBe('1 B, 2 C, 3 A, 4 D');
      expect(decided('ABCD', LEVEL, 'D A')).toBe('1 B, 2 C, 3 A, 4 D');
    });

    it('separates teams that shared a position', () => {
      expect(decided('ABC', 'A 7-5 C, B 7-5 C', 'B A')).toBe('1 B, 2 A, 3 C');
      expect(decided('ABCD', 'A 7-5 D, B 7-5 D, C 7-5 D', 'C A')).toBe('1 C, 2= A, 2= B, 4 D');
    });

    it('takes them in turn, the later having the last word', () => {
      expect(decided('ABCD', LEVEL, 'A B', 'C A')).toBe('1 C, 2 A, 3 B, 4 D');
      expect(decided('ABCD', LEVEL, 'A B', 'B A')).toBe('1 B, 2 A, 3 C, 4 D');
    });

    it('leaves what each team has as it was', () => {
      const played = matches(LEVEL);
      const byTeam = (deciders: Decider[]) =>
        standings(teams('ABCD'), played, POINTS, deciders).map(({ position: _, ...row }) => row).toSorted((a, b) => (a.teamId < b.teamId ? -1 : 1));
      expect(byTeam([{ winnerId: 'A', loserId: 'B' }])).toEqual(byTeam([]));
    });
  });

  it('is the same whatever order results come in', () => {
    const played = matches('B 8-4 A, A 7-5 C, C 9-3 B, A 10-2 D, B 10-2 D, C 7-5 D');
    expect(standings(teams('DCBA'), played.toReversed(), POINTS)).toEqual(standings(teams('ABCD'), played, POINTS));
  });
});
