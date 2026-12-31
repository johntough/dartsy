import { describe, expect, it } from 'vitest';
import { ORDER_OF_PLAY } from '../src/group-draw';
import type { GroupStage } from '../src/group-setup';
import { chooseMarker, moveInGroups, nextOnBoard, refreshGroups } from '../src/group-schedule';
import { markerView, naturalMarker } from '../src/markers';
import type { Result, StoredTournament } from '../src/tournament-bracket';
import { startOnBoard } from '../src/tournament-schedule';
import { type GroupTournament, groupsOf, matchesOf } from '../src/tournament-matches';
import { groupTournament, scoringOf } from './fakes';

/*
 * Boards and markers in a tournament with groups (spec: group-tournaments, D17-D20, D34, D38-D45). Whole tournaments are in
 * group-schedule.simulation.test.ts.
 *
 * The usual one has groups of 4, in seats 0-3 and 4-7. Each plays, as [top, bottom, marker]:
 * [1 2 0] [0 3 2] [0 1 3] [2 3 1] [0 2 3] [1 3 2]: matches 3 to 8 for Group 1, and 9 to 14 for Group 2.
 */

const top: Result = { top: 2, bottom: 0 };
const bottom: Result = { top: 0, bottom: 2 };

const make = (change: Partial<StoredTournament> = {}, stage: Partial<GroupStage> = {}) =>
  refreshGroups(groupTournament(change, stage) as GroupTournament);
/** One group of `size`, and another of 4, with `advancing` through. */
const withGroupOf = (size: number, advancing: 2 | 4 = 2) => {
  const groups = [Array.from({ length: size }, (_, i) => `A${i}`), ['Eve', 'Fay', 'Gus', 'Hal', 'Ida'].slice(0, advancing + 1)];
  const matches = groups.reduce((sum, group) => sum + ORDER_OF_PLAY[group.length]!.length, 0);
  return make({ playerCount: size + advancing + 1, results: Array(2 * advancing - 1 + matches).fill(null) }, { groups, advancing });
};
const enter = (t: GroupTournament, index: number, result: Result | null) => refreshGroups({ ...t, results: t.results.with(index, result) });
const start = (t: GroupTournament, index: number) => refreshGroups({ ...t, scoring: startOnBoard(t.scoring, index, 2) });
const move = (t: GroupTournament, index: number, to: Parameters<typeof moveInGroups>[2]) => {
  const moved = moveInGroups(t, index, to);
  return moved && refreshGroups(moved);
};
const remove = (t: GroupTournament, seat: number) => refreshGroups({ ...t, groupStage: { ...t.groupStage, removed: [...t.groupStage.removed, seat] } });
/** The matches on boards: "board: match, marked by seat". */
const boards = ({ scoring, groupStage }: GroupTournament) =>
  Object.entries(scoring.schedule)
    .map(([index, { board }]) => `${board}: ${index} by ${groupStage.markers[index] ?? 'nobody'}`)
    .toSorted();
/** Finishes every match of a group, the lower seat winning, but for those in `except`. */
const finishGroup = (t: GroupTournament, group: number, except: number[] = []) =>
  groupsOf(t.groupStage, t.results)[group]!.matches.reduce(
    (changed, { match, top: a, bottom: b }) => (except.includes(match.index) || match.state !== 'ready' ? changed : enter(changed, match.index, a < b ? top : bottom)),
    t,
  );
const finishGroups = (t: GroupTournament) => t.groupStage.groups.reduce((changed, _, group) => finishGroup(changed, group), t);

describe('a group on its own board', () => {
  it('plays its matches in order, each with its marker', () => {
    let t = make();
    expect(boards(t)).toEqual(['1: 3 by 0', '2: 9 by 4']);
    t = enter(t, 3, top);
    expect(boards(t)).toEqual(['1: 4 by 2', '2: 9 by 4']);
    expect(nextOnBoard(t, 1)).toBe(5);
    expect(nextOnBoard(t, 2)).toBe(10);
    t = finishGroup(t, 0);
    // Its board has nothing to do until the other group finishes.
    expect(boards(t)).toEqual(['2: 9 by 4']);
    expect(nextOnBoard(t, 1)).toBeUndefined();
    expect(t.groupStage.finished).toEqual([3, 4, 5, 6, 7, 8]);
  });

  it('skips a held match until it is released, and changes nothing before the draw', () => {
    let t = move(make(), 3, 'hold')!;
    expect(boards(t)).toEqual(['1: 4 by 2', '2: 9 by 4']);
    expect(t.scoring.held).toEqual([3]);
    t = enter(move(t, 3, 'queue')!, 4, top);
    expect(boards(t)).toEqual(['1: 3 by 0', '2: 9 by 4']);
    const undrawn = groupTournament({ results: [] }, { groups: [] }) as GroupTournament;
    expect(refreshGroups(undrawn)).toEqual(undrawn);
  });

  it('can have one of its matches played ahead of the one waiting, but not of a live one', () => {
    const t = move(make(), 7, { board: 1 })!;
    expect(boards(t)).toEqual(['1: 7 by 3', '2: 9 by 4']);
    expect(boards(enter(t, 7, top))).toEqual(['1: 3 by 0', '2: 9 by 4']);
    expect(move(start(make(), 3), 7, { board: 1 })).toBeUndefined();
    expect(move(start(make(), 3), 3, { board: 1 })).toBeUndefined();
    expect(boards(move(make(), 13, { board: 2 })!)).toEqual(['1: 3 by 0', '2: 13 by 7']);
    // A held one is released by it.
    expect(move(move(move(make(), 5, 'hold')!, 7, 'hold')!, 5, { board: 1 })!.scoring.held).toEqual([7]);
    // And to its own board when there's nothing on it.
    const last = move(finishGroup(make(), 0, [8]), 8, 'hold')!;
    expect(boards(last)).toEqual(['2: 9 by 4']);
    expect(boards(move(last, 8, { board: 1 })!)).toEqual(['1: 8 by 2', '2: 9 by 4']);
  });

  it('finds another marker when the one it falls to was removed, not one who plays next', () => {
    // In a group of 6, [1 2 5] [0 4 1] [3 5 2]: with 5 gone from the third, the next is [1 4 5].
    let t = withGroupOf(6);
    expect(boards(t)[0]).toBe('1: 3 by 5');
    t = remove(t, 5);
    // 0 and 4 play next; 3 doesn't.
    expect(boards(t)[0]).toBe('1: 3 by 3');
    expect(matchesOf(t)[5]!.state).toBe('void');
    t = enter(enter(t, 3, top), 4, top);
    // [1 4 5] next, as [3 5 2] is void: 0 and 3 play after it, so whoever has marked least of 0, 2 and 3 who isn't one of them.
    expect(boards(t)[0]).toBe('1: 6 by 2');
  });

  it('asks whoever has marked least, if nothing else separates them', () => {
    const t = withGroupOf(6);
    const chosen = { ...t.groupStage.markers, 10: 0, 11: 3, 12: 3 };
    // Nobody left in the queue but void matches: 0, 3 and 4 are free, and 4 hasn't marked.
    const last = refreshGroups({ ...t, scoring: { ...t.scoring, held: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17] }, groupStage: { ...t.groupStage, removed: [5], markers: chosen } });
    expect(boards(last)[0]).toBe('1: 3 by 4');
  });
});

describe('a match moved to a board whose group has finished (D18, D34, D42)', () => {
  /** Group 1 still to play, on board 1; Group 2 finished, so board 2 is free. */
  const slow = () => finishGroup(make(), 1);

  it("isn't moved to one that's still playing, busy or closed", () => {
    expect(move(make(), 6, { board: 2 })).toBeUndefined();
    expect(move(slow(), 4, { board: 3 })).toBeUndefined();
    // Nothing is on Group 2's board, but it has a match on hold.
    const held = move(finishGroup(make(), 1, [14]), 14, 'hold')!;
    expect(boards(held)).toEqual(['1: 3 by 0']);
    expect(move(held, 4, { board: 2 })).toBeUndefined();
    expect(move(start(slow(), 3), 3, { board: 2 })).toBeUndefined();
    const six = finishGroup(withGroupOf(7), 1);
    // [0 2 4] waits on board 1; [1 5 2] can go, and then [4 6 5] can't, as board 2 is busy.
    const moved = move(six, 4, { board: 2 })!;
    expect(moved.scoring.schedule).toEqual({ 3: { board: 1, state: 'waiting' }, 4: { board: 2, state: 'waiting' } });
    expect(move(moved, 5, { board: 2 })).toBeUndefined();
    expect(nextOnBoard(moved, 1)).toBe(5);
  });

  it("isn't moved while a player is on another board", () => {
    // Bob and Cat are on board 1.
    for (const index of [5, 6, 7, 8]) expect(move(slow(), index, { board: 2 })).toBeUndefined();
  });

  it('takes the one marking, in a group of 4, and both then need a marker (D42)', () => {
    const t = move(start(slow(), 3), 4, { board: 2 })!;
    expect(boards(t)).toEqual(['1: 3 by nobody', '2: 4 by nobody']);
    expect(t.groupStage.markers).not.toHaveProperty('3');
    expect(markerView(t, matchesOf(t)[3]!)).toEqual({ kind: 'needed' });
    // Everyone is playing, so board 1 has nothing next until board 2 finishes.
    expect(nextOnBoard(t, 1)).toBeUndefined();
    // Match 5 is Ann and Bob's, and Ann is still on board 2: so are Bob and Cat's opponents in the rest.
    const waits = enter(t, 3, top);
    expect(boards(waits)).toEqual(['2: 4 by 2']);
    expect(boards(enter(waits, 4, top))).toEqual(['1: 5 by 3']);
  });

  it('keeps its marker if they are free, and has none if they are not', () => {
    // [0 2 4], marked by 4, is on board 1. [1 5 2] is marked by 2, who is playing; [3 5 6] by 6, who is free.
    const t = finishGroup(withGroupOf(7), 1);
    expect(boards(move(t, 4, { board: 2 })!)).toEqual(['1: 3 by 4', '2: 4 by nobody']);
    expect(boards(move(t, 8, { board: 2 })!)).toEqual(['1: 3 by 4', '2: 8 by 6']);
    // [3 6 5] with 4 chosen, who is marking on board 1 by the time it moves.
    const chosen = { ...t, groupStage: { ...t.groupStage, markers: { ...t.groupStage.markers, 10: 4 } } };
    expect(boards(move(chosen, 10, { board: 2 })!)).toEqual(['1: 3 by 4', '2: 10 by 5']);
  });

  it("frees the board, and its own board, when it's done", () => {
    const t = move(finishGroup(withGroupOf(7), 1), 8, { board: 2 })!;
    expect(boards(enter(t, 8, top))).toEqual(['1: 3 by 4']);
    // Back to its own board, ahead of the match waiting there.
    expect(boards(move(t, 8, { board: 1 })!)).toEqual(['1: 8 by 6']);
  });

  it('can go to a board with no group, once there are more', () => {
    const t = finishGroups(make());
    const more = enter({ ...t, scoring: { ...t.scoring, boardCount: 3 } }, 8, null);
    expect(boards(more)).toEqual(['1: 8 by 2']);
    expect(boards(move(more, 8, { board: 3 })!)).toEqual(['3: 8 by 2']);
    // Two to play again: the second waits for its own board, not the spare one.
    expect(boards(enter(more, 7, null))).toEqual(['1: 8 by 2']);
  });
});

describe("the knockout's markers", () => {
  it('are the bottom players first, then the loser of the later match (D39, D40)', () => {
    let t = finishGroups(make());
    // Group 2 finished last, so its bottom player comes first.
    expect(boards(t)).toEqual(['1: 0 by 7', '2: 1 by 3']);
    expect(nextOnBoard(t, 1)).toBeUndefined();
    expect(markerView(t, matchesOf(t)[2]!)).toEqual({ kind: 'loserOf', round: 'Semi-finals' });
    const wonBy = (first: number, second: number) => boards(enter(enter(t, first, { top: 3, bottom: 0 }), second, { top: 3, bottom: 0 }));
    // Ann v Fay, Eve v Bob.
    expect(wonBy(0, 1)).toEqual(['1: 2 by 1']);
    expect(wonBy(1, 0)).toEqual(['1: 2 by 5']);
    t = enter(enter(t, 0, { top: 0, bottom: 3 }), 1, { walkover: 'top' });
    // Bob lost by a walkover, so may have left: Ann does it (D44).
    expect(boards(t)).toEqual(['1: 2 by 0']);
  });

  it('are whoever went out last, if both lost by a walkover', () => {
    let t = finishGroups(make());
    t = enter(enter(t, 0, { walkover: 'top' }), 1, { walkover: 'top' });
    expect(boards(t)).toEqual(['1: 2 by 7']);
  });

  it("are each board's last loser, when more play than went out of the groups (D43)", () => {
    let t = finishGroups(withGroupOf(5, 4));
    expect(boards(t)).toEqual(['1: 0 by 9', '2: 1 by 4']);
    // A0 v Hal, then board 2's Fay v A2.
    t = enter(t, 0, { top: 3, bottom: 0 });
    expect(boards(t)).toEqual(['1: 2 by 8', '2: 1 by 4']);
    t = enter(t, 1, { top: 3, bottom: 0 });
    expect(boards(t)).toEqual(['1: 2 by 8', '2: 3 by 2']);
  });

  it('give the break to those who finished first, when more went out than are needed', () => {
    const groups = [0, 1, 2, 3].map((group) => ['a', 'b', 'c'].map((name) => `${name}${group}`));
    let t = make({ playerCount: 12, results: Array(3 + 12).fill(null), scoring: scoringOf({ boardCount: 4 }) }, { groupCount: 4, advancing: 1, groups });
    for (const group of [2, 0, 3, 1]) t = finishGroup(t, group);
    expect(boards(t)).toEqual(['1: 0 by 5', '2: 1 by 11']);
  });

  it('are the losers of the two matches that lead to each, whatever else has finished since', () => {
    const groups = [0, 1, 2, 3].map((group) => ['a', 'b', 'c'].map((name) => `${name}${group}`));
    const eight = make({ playerCount: 12, results: Array(7 + 12).fill(null), scoring: scoringOf({ boardCount: 4 }) }, { groupCount: 4, groups });
    const wins: Result = { top: 3, bottom: 0 };
    // a0 v b2, b1... as seats: 0 v 7, 3 v 10, 6 v 1, 9 v 4. The bottom players win none.
    const t = [1, 0, 2, 3].reduce((changed, index) => enter(changed, index, wins), finishGroups(eight));
    expect(boards(t)).toEqual(['1: 4 by 7', '2: 5 by 4']);
    expect(markerView(t, matchesOf(t)[6]!)).toEqual({ kind: 'loserOf', round: 'Semi-finals' });
    expect(boards(enter(enter(t, 5, wins), 4, wins))).toEqual(['1: 6 by 3']);
    const other = [0, 1, 3, 2].reduce((changed, index) => enter(changed, index, wins), finishGroups(eight));
    expect(boards(other)).toEqual(['1: 4 by 10', '2: 5 by 1']);
  });

  it('are still those losers when a match has had to wait for a board', () => {
    const groups = [0, 1, 2, 3].map((group) => ['a', 'b', 'c'].map((name) => `${name}${group}`));
    const four = finishGroups(make({ playerCount: 12, results: Array(7 + 12).fill(null), scoring: scoringOf({ boardCount: 4 }) }, { groupCount: 4, groups }));
    const one = refreshGroups({ ...four, scoring: { ...four.scoring, boardCount: 1 } });
    const wins: Result = { top: 3, bottom: 0 };
    const play = (order: number[]) => order.reduce((changed, index) => enter(changed, index, wins), one);
    // The losers of 0 to 3 are 7, 10, 1 and 4.
    expect(boards(play([1, 0, 2, 3]))).toEqual(['1: 4 by 7']);
    expect(boards(play([0, 1, 3, 2]))).toEqual(['1: 4 by 10']);
    expect(boards(play([1, 0, 2, 3, 4]))).toEqual(['1: 5 by 4']);
    expect(boards(play([0, 1, 3, 2, 4]))).toEqual(['1: 5 by 1']);
  });

  it('count from the last match of a player, whichever side they were on', () => {
    const groups = [0, 1, 2, 3].map((group) => ['a', 'b', 'c'].map((name) => `${name}${group}`));
    let t = make({ playerCount: 12, results: Array(3 + 12).fill(null), scoring: scoringOf({ boardCount: 4 }) }, { groupCount: 4, advancing: 1, groups });
    // Group 1's matches are 3 to 5: a v c, a v b, b v c. b loses both, the last as the top player, after every other group.
    t = enter(enter(t, 3, top), 4, top);
    for (const group of [1, 2, 3]) t = finishGroup(t, group);
    t = enter(t, 5, bottom);
    expect(boards(t)).toEqual(['1: 0 by 1', '2: 1 by 11']);
    // The final's is a loser, though there are bottom players to spare.
    t = enter(enter(t, 0, { top: 3, bottom: 0 }), 1, { top: 3, bottom: 0 });
    expect(boards(t)).toEqual(['1: 2 by 9']);
  });

  it('follow a correction to who went out, before they start', () => {
    const t = finishGroups(make());
    // Cat beats Bob, and so is second: Bob is third, and Dan still last.
    const corrected = enter(t, 3, bottom);
    expect(matchesOf(corrected)[1]).toMatchObject({ top: 'Eve', bottom: 'Cat' });
    expect(boards(corrected)).toEqual(['1: 0 by 7', '2: 1 by 3']);
    // Cleared, there's no knockout to mark; played again, Group 1 finished last.
    const cleared = enter(t, 8, null);
    expect(boards(cleared)).toEqual(['1: 8 by 2']);
    expect(Object.keys(cleared.groupStage.markers)).not.toContain('0');
    expect(boards(enter(cleared, 8, top))).toEqual(['1: 0 by 3', '2: 1 by 7']);
  });

  it('wait for a player who is marking', () => {
    // One board. The director has Bob, who is in match 1, mark match 0.
    let t = finishGroups(make());
    t = refreshGroups({ ...t, scoring: { ...t.scoring, boardCount: 1 } });
    t = refreshGroups(chooseMarker(t, 0, 1)!);
    expect(boards(t)).toEqual(['1: 0 by 1']);
    t = refreshGroups({ ...t, scoring: { ...t.scoring, boardCount: 2 } });
    expect(boards(t)).toEqual(['1: 0 by 1']);
    // Sent to a board, Bob plays, and match 0 finds another.
    expect(boards(move(t, 1, { board: 2 })!)).toEqual(['1: 0 by 7', '2: 1 by 3']);
  });
});

describe('choosing a marker (D45)', () => {
  it('is anyone not playing, marking or removed, or a volunteer', () => {
    const t = remove(make(), 7);
    const can = (index: number) => [0, 1, 2, 3, 4, 5, 6, 7, 'volunteer' as const].filter((marker) => chooseMarker(t, index, marker) !== undefined);
    // Bob v Cat marked by Ann; Fay v Gus marked by Eve.
    expect(boards(t)).toEqual(['1: 3 by 0', '2: 9 by 4']);
    expect(can(3)).toEqual([0, 3, 'volunteer']);
    // Ann v Bob, still to come.
    expect(can(5)).toEqual([3, 'volunteer']);
    expect(refreshGroups(chooseMarker(t, 3, 3)!).groupStage.markers).toMatchObject({ 3: 3, 9: 4 });
  });

  it("is kept until the match, unless they're busy by then", () => {
    let t = refreshGroups(chooseMarker(make(), 5, 'volunteer')!);
    expect(markerView(t, matchesOf(t)[5]!)).toEqual({ kind: 'volunteer' });
    t = enter(enter(t, 3, top), 4, top);
    expect(boards(t)).toEqual(['1: 5 by volunteer', '2: 9 by 4']);
    // Any number of matches can have one.
    const both = refreshGroups(chooseMarker(t, 9, 'volunteer')!);
    expect(boards(both)).toEqual(['1: 5 by volunteer', '2: 9 by volunteer']);
    expect(boards(move(both, 7, { board: 1 })!)).toEqual(['1: 7 by 3', '2: 9 by volunteer']);
    expect(boards(move(move(both, 7, { board: 1 })!, 5, { board: 1 })!)).toEqual(['1: 5 by volunteer', '2: 9 by volunteer']);
    // Kept with the match on hold, and once it's played.
    t = move(t, 5, 'hold')!;
    expect(t.groupStage.markers[5]).toBe('volunteer');
    // Hal, who plays by the time it's wanted.
    t = refreshGroups(chooseMarker(make(), 4, 7)!);
    t = enter(t, 9, top);
    expect(boards(t)).toEqual(['1: 3 by 0', '2: 10 by 6']);
    expect(boards(enter(t, 3, top))).toEqual(['1: 4 by 2', '2: 10 by 6']);
  });
});

describe('markerView', () => {
  it('is who is planned, by name, then who did it', () => {
    let t = make();
    const view = (index: number) => markerView(t, matchesOf(t)[index]!);
    expect(view(3)).toEqual({ kind: 'player', seat: 0, name: 'Ann' });
    expect(view(4)).toEqual({ kind: 'player', seat: 2, name: 'Cat' });
    t = enter(t, 4, top);
    // Entered by hand, so nobody marked it.
    expect(view(4)).toBeNull();
    t = remove(t, 3);
    expect(view(5)).toBeNull();
    expect(naturalMarker(t, 5)).toBeUndefined();
    expect(view(4)).toBeNull();
    t = enter(t, 3, top);
    expect(view(3)).toEqual({ kind: 'player', seat: 0, name: 'Ann' });
  });

  it('is nobody yet for a knockout match with none to spare', () => {
    const t = finishGroups(withGroupOf(5, 4));
    expect(markerView(t, matchesOf(t)[1]!)).toMatchObject({ kind: 'player', seat: 4 });
    expect(markerView(t, matchesOf(t)[2]!)).toBeNull();
  });
});

describe('what is recorded about results', () => {
  it('has them in the order they finished, without any that were cleared', () => {
    let t = [9, 3, 4].reduce((changed, index) => enter(changed, index, top), make());
    expect(t.groupStage.finished).toEqual([9, 3, 4]);
    t = enter(enter(t, 3, null), 3, top);
    expect(t.groupStage.finished).toEqual([9, 4, 3]);
    expect(enter(t, 9, bottom).groupStage.finished).toEqual([9, 4, 3]);
  });

  it('drops the darts of a match a board no longer has the result of', () => {
    const totals = { 3: { top: [501, 20], bottom: [400, 20] }, 4: { top: [501, 20], bottom: [400, 20] } } satisfies GroupStage['totals'];
    const t = make({ results: Array(15).fill(null).with(3, top).with(4, top), scoring: scoringOf({ scored: [3] }) }, { totals });
    expect(t.groupStage.totals).toEqual({ 3: totals[3] });
  });

  it('drops a bull once other players are level (D37)', () => {
    // Ann, Bob and Cat beat each other in a circle; Ann v Cat is match 7.
    let t = enter(finishGroup(make(), 0), 7, bottom);
    const bull = (seats: number[]) => refreshGroups({ ...t, groupStage: { ...t.groupStage, bulls: [seats] } });
    t = bull([2, 0, 1]);
    expect(t.groupStage.bulls).toEqual([[2, 0, 1]]);
    expect(enter(t, 9, top).groupStage.bulls).toEqual([[2, 0, 1]]);
    expect(enter(t, 7, top).groupStage.bulls).toEqual([]);
    expect(enter(t, 7, null).groupStage.bulls).toEqual([]);
    expect(remove(t, 3).groupStage.bulls).toEqual([[2, 0, 1]]);
    expect(remove(t, 0).groupStage.bulls).toEqual([]);
    expect(bull([0, 1]).groupStage.bulls).toEqual([]);
  });
});
