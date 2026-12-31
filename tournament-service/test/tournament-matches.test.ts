import { describe, expect, it } from 'vitest';
import { matchInfo } from '../src/board-match';
import { type StoredTournament, bracketMatches } from '../src/tournament-bracket';
import {
  areGroupsPlayed,
  bracketSizeOf,
  groupRun,
  groupsOf,
  isGroupMatch,
  knockoutOf,
  matchesOf,
  mayChangeResult,
  outcomeOf,
  placeOf,
} from '../src/tournament-matches';
import { toView } from '../src/tournament-view';
import { groupTournament, groupsPlayed, scoringOf, storedTournament, undrawnTournament } from './fakes';

const undrawn = () => groupTournament({ players: ['Ann'], results: [], status: 'upcoming' }, { groups: [] });
/** With its groups finished, in the order of their seats, and the first `knockout` matches of the knockout won by the top player. */
const played = (knockout = 0, change: Partial<StoredTournament> = {}) => {
  const results = groupsPlayed(groupTournament());
  results.fill({ top: 3, bottom: 1 }, 0, knockout);
  return groupTournament({ results, ...change });
};
const names = (tournament: StoredTournament) => knockoutOf(tournament).map(({ top, bottom }) => `${top} v ${bottom}`);

describe('a tournament with groups', () => {
  it("numbers the knockout's matches first, then each group's in the order they're played", () => {
    const matches = matchesOf(groupTournament());
    expect(matches.map(({ index }) => index)).toEqual(Array.from({ length: 15 }, (_, i) => i));
    expect(matches.slice(0, 3)).toEqual([0, 1, 2].map((index) => ({ index, top: null, bottom: null, result: null, winner: null, state: 'waiting' })));
    expect(matches[3]).toEqual({ index: 3, top: 'Bob', bottom: 'Cat', result: null, winner: null, state: 'ready' });
    expect(matches[9]).toMatchObject({ top: 'Fay', bottom: 'Gus' });
    expect(groupsOf(groupTournament().groupStage!, Array(15).fill(null))[1]!.matches[0]).toMatchObject({ top: 5, bottom: 6 });
  });

  it('has none before the draw', () => {
    expect(matchesOf(undrawn())).toEqual([]);
    expect(outcomeOf(undrawn())).toEqual({ status: 'upcoming', champion: null });
    expect(areGroupsPlayed(undrawn())).toBe(false);
  });

  it('has a knockout only once every group match is played (D23)', () => {
    const results = groupsPlayed(groupTournament());
    for (let index = 3; index < 15; index++) {
      const one = groupTournament({ results: results.with(index, null) });
      expect(knockoutOf(one), `without match ${index}`).toEqual([]);
      expect(areGroupsPlayed(one)).toBe(false);
      expect(outcomeOf(one)).toEqual({ status: 'inProgress', champion: null });
    }
    expect(names(played())).toEqual(['Ann v Fay', 'Eve v Bob', 'null v null']);
    expect(areGroupsPlayed(played())).toBe(true);
    expect(matchesOf(played()).slice(0, 3)).toEqual(knockoutOf(played()));
    expect(matchesOf(played())).toHaveLength(15);
  });

  it('has no knockout while two who go through are level, whichever group they are in', () => {
    // In each group the first three beat one another in a circle, and the fourth loses to them all.
    for (const [index, group] of [[3, 0], [9, 1]] as const) {
      const { results } = played();
      const { matches } = groupsOf(groupTournament().groupStage!, results)[group]!;
      const first = group * 4;
      const final = matches.find(({ top, bottom }) => [top, bottom].toSorted().join() === [first, first + 2].join())!;
      expect(final.match.index).toBeGreaterThan(index);
      const circle = results.with(final.match.index, final.top === first ? { top: 0, bottom: 2 } : { top: 2, bottom: 0 });
      const tournament = groupTournament({ results: circle });
      expect(knockoutOf(tournament)).toEqual([]);
      expect(areGroupsPlayed(tournament)).toBe(true);
      expect(outcomeOf(tournament).status).toBe('inProgress');
      expect(toView(tournament, 'bob').groupStage!.groups.map(({ level }) => level)[group]).toEqual([[first, first + 1, first + 2]]);
    }
  });

  it('is won by the winner of the final', () => {
    expect(names(played(2))).toEqual(['Ann v Fay', 'Eve v Bob', 'Ann v Eve']);
    expect(outcomeOf(played(2))).toEqual({ status: 'inProgress', champion: null });
    expect(outcomeOf(played(3))).toEqual({ status: 'complete', champion: 'Ann' });
  });

  it("says which group or round a match is in, and what it's the best of", () => {
    const tournament = played();
    expect([0, 2, 3, 8, 9, 14].map((index) => placeOf(tournament, index))).toEqual([
      { round: 'Semi-finals', bestOf: 5 },
      { round: 'Final', bestOf: 5 },
      { round: 'Group 1 · Match 1 of 6', bestOf: 3 },
      { round: 'Group 1 · Match 6 of 6', bestOf: 3 },
      { round: 'Group 2 · Match 1 of 6', bestOf: 3 },
      { round: 'Group 2 · Match 6 of 6', bestOf: 3 },
    ]);
    expect([2, 3].map((index) => isGroupMatch(tournament, index))).toEqual([false, true]);
    expect(bracketSizeOf(tournament)).toBe(4);
    expect(matchInfo(tournament, 9)).toEqual({ matchIndex: 9, top: 'Fay', bottom: 'Gus', round: 'Group 2 · Match 1 of 6', bestOf: 3, startingScore: 501 });
  });

  it("lets a group's results change until a knockout match has started (D24)", () => {
    const may = (tournament: StoredTournament) => [0, 2, 3, 14].map((index) => mayChangeResult(tournament, index));
    expect(may(groupTournament())).toEqual([false, false, true, true]);
    expect(may(played())).toEqual([true, false, true, true]);
    expect(may(played(1))).toEqual([true, false, false, false]);
    const on = (state: { board: number; state: 'waiting' } | { board: number; state: 'live'; attempt: number }) =>
      played(0, { scoring: scoringOf({ schedule: { 1: state } }) });
    expect(may(on({ board: 1, state: 'waiting' }))).toEqual([true, false, true, true]);
    expect(may(on({ board: 1, state: 'live', attempt: 2 }))).toEqual([true, false, false, false]);
    expect(may(played(0, { scoring: undefined }))).toEqual([true, false, true, true]);
  });

  it("follows a player from their group, by seat, so a change of name doesn't lose them (D25)", () => {
    const tournament = played(3);
    const [match] = knockoutOf(tournament);
    const run = groupRun(tournament, { match: match!, side: 'top' });
    expect(run.map(({ match: { index }, side, round }) => [index, side, round])).toEqual([[4, 'top', 'Group 1'], [5, 'top', 'Group 1'], [7, 'top', 'Group 1']]);
    // Second in Group 2, on either side of their matches.
    const second = groupRun(tournament, { match: match!, side: 'bottom' });
    expect(second.map(({ match: { index }, side }) => [index, side])).toEqual([[9, 'top'], [11, 'bottom'], [14, 'top']]);
    const other = groupRun(tournament, { match: knockoutOf(tournament)[1]!, side: 'top' });
    expect(other.map(({ match: { top } }) => top)).toEqual(['Eve', 'Eve', 'Eve']);
  });
});

describe('a knockout alone', () => {
  const knockout = storedTournament({ results: [{ top: 3, bottom: 1 }, null, null] });

  it('has only its bracket', () => {
    expect(matchesOf(knockout)).toEqual(bracketMatches(knockout.lines, knockout.results));
    expect(knockoutOf(knockout)).toEqual(matchesOf(knockout));
    expect(isGroupMatch(knockout, 3)).toBe(false);
    expect(areGroupsPlayed(knockout)).toBe(true);
    expect(groupRun(knockout, { match: matchesOf(knockout)[0]!, side: 'top' })).toEqual([]);
    expect(outcomeOf(undrawnTournament())).toEqual({ status: 'upcoming', champion: null });
    expect(outcomeOf(knockout)).toEqual({ status: 'inProgress', champion: null });
    expect(toView(knockout, 'bob')).not.toHaveProperty('groupStage');
  });
});

describe('toView of a tournament with groups', () => {
  it('has the settings, tables and matches, and no rounds until the groups are decided', () => {
    const view = toView(groupTournament({ results: groupTournament().results.with(3, { top: 2, bottom: 1 }) }), 'bob');
    expect(view).toMatchObject({ status: 'inProgress', champion: null, players: [], rounds: [] });
    const { groups, ...settings } = view.groupStage!;
    expect(settings).toEqual({ maxPlayers: 24, groupCount: 2, advancing: 2, bestOf: 3 });
    expect(groups.map(({ name, level, matches }) => [name, level, matches.length])).toEqual([['Group 1', [], 6], ['Group 2', [], 6]]);
    expect(groups[0]!.table[0]).toMatchObject({ seat: 1, name: 'Bob', points: 2 });
    expect(groups[0]!.matches[0]).toEqual({
      index: 3, top: 'Bob', bottom: 'Cat', result: { top: 2, bottom: 1 }, winner: 'top', state: 'played',
      schedule: null, corrected: false, hasStats: false, marker: null,
    });
  });

  it('then has the knockout, in its own format', () => {
    const view = toView(played(3), 'bob');
    expect(view.rounds.map(({ name, bestOf, matches }) => [name, bestOf, matches.length])).toEqual([['Semi-finals', 5, 2], ['Final', 5, 1]]);
    expect(view).toMatchObject({ status: 'complete', champion: 'Ann' });
    expect(view.groupStage!.groups[0]!.table.map(({ name, isThrough }) => [name, isThrough])).toEqual([['Ann', true], ['Bob', true], ['Cat', false], ['Dan', false]]);
  });

  it('has no groups before the draw', () => {
    expect(toView(undrawn(), 'bob')).toMatchObject({ status: 'upcoming', players: ['Ann'], rounds: [], groupStage: { groups: [], groupCount: 2 } });
  });
});
