import { describe, expect, it } from 'vitest';
import { type Result, type Scoring, bracketMatches } from '../src/tournament-bracket';
import {
  boardState,
  correctResult,
  isLive,
  isClosed,
  isLocked,
  moveMatch,
  reschedule,
  scoredOnBoard,
  startOnBoard,
} from '../src/tournament-schedule';
import { scoringOf } from './fakes';

const win: Result = { top: 3, bottom: 0 };
const waiting = (board: number) => ({ board, state: 'waiting' as const });
const live = (board: number, attempt = 1) => ({ board, state: 'live' as const, attempt });
const names = (count: number) => Array.from({ length: count }, (_, i) => `P${i + 1}`);

/** The matches of a full bracket of `size`, with results for the matches given. */
function bracket(size: number, results: Record<number, Result> = {}) {
  return bracketMatches(names(size), Array.from({ length: size - 1 }, (_, i) => results[i] ?? null));
}

const scheduled = (size: number, scoring: Partial<Scoring>, results?: Record<number, Result>) =>
  reschedule(bracket(size, results), scoringOf(scoring));

describe('reschedule', () => {
  it('gives the first ready matches to the boards in order', () => {
    expect(scheduled(16, { boardCount: 4 }).schedule).toEqual({ 0: waiting(1), 1: waiting(2), 2: waiting(3), 3: waiting(4) });
  });

  it('leaves boards free when there are more than matches, and skips byes', () => {
    const lines = ['A', null, 'B', 'C', 'D', null, 'E', null];
    const matches = bracketMatches(lines, Array(7).fill(null));

    // D and E, both through on byes, are ready for round 2 already.
    expect(reschedule(matches, scoringOf({ boardCount: 8 })).schedule).toEqual({ 1: waiting(1), 5: waiting(2) });
  });

  it('gives the board a result frees to the next ready match, and leaves the others where they are', () => {
    const schedule = { 0: waiting(1), 1: live(2) };

    expect(scheduled(8, { schedule }, { 0: win }).schedule).toEqual({ 1: live(2), 2: waiting(1) });
  });

  it('plays a round before the next one, though a later match is ready too', () => {
    // Match 4 (round 2) is ready, and so are 2 and 3.
    expect(scheduled(8, { boardCount: 1 }, { 0: win, 1: win }).schedule).toEqual({ 2: waiting(1) });
    expect(scheduled(8, { boardCount: 3 }, { 0: win, 1: win }).schedule).toEqual({ 2: waiting(1), 3: waiting(2), 4: waiting(3) });
  });

  it('gives the final to the lowest free board', () => {
    const results = { 0: win, 1: win };

    expect(scheduled(4, { boardCount: 4, schedule: { 0: live(3) } }, results).schedule).toEqual({ 2: waiting(1) });
  });

  it('schedules nothing before the draw, or once every match has a result', () => {
    expect(reschedule([], scoringOf()).schedule).toEqual({});
    expect(scheduled(4, { schedule: { 2: live(1) } }, { 0: win, 1: win, 2: win }).schedule).toEqual({});
  });

  it('passes over held matches, and forgets a hold once the match has a result', () => {
    expect(scheduled(8, { held: [0, 2] })).toMatchObject({ schedule: { 1: waiting(1), 3: waiting(2) }, held: [0, 2] });
    expect(scheduled(8, { held: [0, 2] }, { 0: { walkover: 'top' } }).held).toEqual([2]);
  });

  it('takes a match off its board when a cleared result takes away one of its players', () => {
    const before = scheduled(4, { boardCount: 1 }, { 0: win, 1: win });
    expect(before.schedule).toEqual({ 2: waiting(1) });

    expect(reschedule(bracket(4, { 1: win }), before).schedule).toEqual({ 0: waiting(1) });
  });

  it('returns a waiting match on a closed board to the queue, and lets a live one finish there without another', () => {
    const schedule = { 0: waiting(3), 1: live(4), 2: waiting(1) };

    const closed = scheduled(8, { boardCount: 2, schedule });
    expect(closed.schedule).toEqual({ 0: waiting(2), 1: live(4), 2: waiting(1) });
    expect(reschedule(bracket(8, { 1: win }), closed).schedule).toEqual({ 0: waiting(2), 2: waiting(1) });
  });

  it('keeps everything else about the scoring, and changes nothing a second time', () => {
    const scoring = scoringOf({ startingScore: 301, scored: [0], corrected: [1] });
    const once = reschedule(bracket(8, { 0: win, 1: win }), scoring);

    expect(once).toMatchObject({ startingScore: 301, boardCount: 2, scored: [0], corrected: [1] });
    expect(reschedule(bracket(8, { 0: win, 1: win }), once)).toEqual(once);
  });

  it.each([1, 3, 8])('never has two matches on a board, or one on two, through a whole tournament on %i boards', (boardCount) => {
    const size = 32;
    const results: Record<number, Result> = {};
    let scoring = reschedule(bracket(size), scoringOf({ boardCount }));
    for (let played = 0; played < size - 1; played++) {
      const boards = Object.values(scoring.schedule).map((entry) => entry.board);
      expect(new Set(boards).size).toBe(boards.length);
      expect(Math.max(...boards)).toBeLessThanOrEqual(boardCount);
      // Boards finish out of order: the last match on any of them, next.
      results[Number(Object.keys(scoring.schedule).at(-1))] = win;
      scoring = reschedule(bracket(size, results), scoring);
    }
    expect(scoring.schedule).toEqual({});
    expect(Object.keys(results)).toHaveLength(size - 1);
  });
});

describe('moveMatch', () => {
  const scoring = scoringOf({ boardCount: 4, schedule: { 0: waiting(1), 1: waiting(2), 2: live(3) }, held: [5, 6] });
  const move = (index: number, to: Parameters<typeof moveMatch>[2]) => moveMatch(scoring, index, to);

  it('holds a match from a board, waiting or live, or from the queue', () => {
    expect(move(0, 'hold')).toEqual({ ...scoring, schedule: { 1: waiting(2), 2: live(3) }, held: [5, 6, 0] });
    expect(move(2, 'hold')).toEqual({ ...scoring, schedule: { 0: waiting(1), 1: waiting(2) }, held: [5, 6, 2] });
    expect(move(7, 'hold')).toEqual({ ...scoring, held: [5, 6, 7] });
    expect(move(5, 'hold')!.held).toEqual([6, 5]);
  });

  it('releases a held match to the queue, and nothing else', () => {
    expect(move(5, 'queue')).toEqual({ ...scoring, held: [6] });
    for (const index of [0, 2, 7]) expect(move(index, 'queue')).toBeUndefined();
  });

  it('moves a match to a free board, from another, the held list or the queue', () => {
    expect(move(0, { board: 4 })).toEqual({ ...scoring, schedule: { 0: waiting(4), 1: waiting(2), 2: live(3) } });
    expect(move(5, { board: 4 })).toEqual({ ...scoring, schedule: { ...scoring.schedule, 5: waiting(4) }, held: [6] });
    expect(move(7, { board: 4 })).toEqual({ ...scoring, schedule: { ...scoring.schedule, 7: waiting(4) } });
  });

  it("swaps with the match waiting there, or sends it back to the queue if there's no board to give it", () => {
    expect(move(0, { board: 2 })!.schedule).toEqual({ 0: waiting(2), 1: waiting(1), 2: live(3) });
    // Strictly: the other's entry is gone, not undefined.
    expect(move(5, { board: 2 })).toStrictEqual({ ...scoring, schedule: { 0: waiting(1), 5: waiting(2), 2: live(3) }, held: [6] });
    expect(move(0, { board: 1 })).toEqual(scoring);
  });

  it("refuses a board that's closed or has a live match, and to move a live match", () => {
    expect(move(0, { board: 5 })).toBeUndefined();
    expect(move(0, { board: 3 })).toBeUndefined();
    expect(move(2, { board: 4 })).toBeUndefined();
  });
});

describe('isLocked', () => {
  it('locks a live match and the two that feed it', () => {
    const scoring = scoringOf({ schedule: { 4: live(1), 3: waiting(2) } });

    expect([0, 1, 2, 3, 4, 5, 6].filter((index) => isLocked(scoring, index, 8))).toEqual([0, 1, 4]);
    expect([0, 3, 4].map((index) => isLive(scoring, index))).toEqual([false, false, true]);
  });

  it('locks a live final', () => {
    expect(isLocked(scoringOf({ schedule: { 2: live(1) } }), 2, 4)).toBe(true);
    expect(isLocked(scoringOf(), 2, 4)).toBe(false);
  });
});

describe('correctResult', () => {
  const scoring = scoringOf({ scored: [0, 1], corrected: [3] });

  it('marks a board-scored match as corrected, whether its result is changed or cleared', () => {
    const corrected = { ...scoring, scored: [0], corrected: [3, 1] };
    for (const after of [null, { top: 2, bottom: 3 }, { top: 3, bottom: 1 }, { top: 2, bottom: 0 }, { walkover: 'top' as const }]) {
      expect(correctResult(scoring, 1, win, after)).toEqual(corrected);
    }
    expect(correctResult(scoring, 1, null, win)).toEqual(corrected);
  });

  it("changes nothing for the same legs, or a match a board didn't score", () => {
    expect(correctResult(scoring, 1, win, { ...win })).toBe(scoring);
    expect(correctResult(scoring, 2, null, win)).toBe(scoring);
    expect(correctResult(scoring, 3, win, null)).toBe(scoring);
  });
});

describe('startOnBoard and scoredOnBoard', () => {
  const schedule = { 0: { board: 1, state: 'waiting' as const }, 1: { board: 2, state: 'waiting' as const } };

  it('makes one match live where it waits', () => {
    expect(startOnBoard(scoringOf({ schedule }), 1, 6).schedule).toEqual({ ...schedule, 1: { board: 2, state: 'live', attempt: 6 } });
  });

  it('gives a match stats, in place of a correction', () => {
    expect(scoredOnBoard(scoringOf({ scored: [2], corrected: [0, 1] }), 1)).toMatchObject({ scored: [2, 1], corrected: [0] });
  });
});

describe('boardState', () => {
  const win = { top: 3, bottom: 0 };
  const matches = (...results: (typeof win | null)[]) => bracketMatches(['A', 'B', 'C', 'D'], results);
  const waiting = (board: number) => ({ board, state: 'waiting' as const });
  const live = (board: number) => ({ board, state: 'live' as const, attempt: 2 });

  it("is the match on the board, even a closed board's live one", () => {
    const scoring = scoringOf({ boardCount: 1, schedule: { 0: waiting(1), 1: live(2) } });

    expect(boardState(matches(null, null, null), scoring, 1)).toEqual({ state: 'next', matchIndex: 0 });
    expect(boardState(matches(null, null, null), scoring, 2)).toEqual({ state: 'live', matchIndex: 1, attempt: 2 });
  });

  it('is closed above the board count, drawn or not', () => {
    const last = scoringOf({ boardCount: 1, schedule: { 1: live(2) } });
    expect([1, 2, 3].map((board) => isClosed(last, board))).toEqual([false, false, true]);
    expect(boardState(matches(null, null, null), scoringOf(), 3)).toEqual({ state: 'closed' });
    expect(boardState([], scoringOf(), 3)).toEqual({ state: 'closed' });
    expect(boardState([], scoringOf(), 2)).toEqual({ state: 'notDrawn' });
  });

  it('is waiting while any match could still come to it: held, or without its players yet', () => {
    expect(boardState(matches(null, null, null), scoringOf({ schedule: { 0: live(1) }, held: [1] }), 2)).toEqual({ state: 'waiting' });
    expect(boardState(matches(win, null, null), scoringOf({ schedule: { 1: live(1) } }), 2)).toEqual({ state: 'waiting' });
    expect(boardState(matches(win, win, null), scoringOf({ held: [2] }), 1)).toEqual({ state: 'waiting' });
  });

  it('is all complete once every match left is on another board, or there are none', () => {
    expect(boardState(matches(win, win, null), scoringOf({ schedule: { 2: waiting(1) } }), 2)).toEqual({ state: 'allComplete' });
    expect(boardState(matches(win, win, win), scoringOf(), 1)).toEqual({ state: 'allComplete' });
    const bye = bracketMatches(['A', null, 'C', 'D'], [null, win, null]);
    expect(boardState(bye, scoringOf({ schedule: { 2: live(1) } }), 2)).toEqual({ state: 'allComplete' });
  });
});
