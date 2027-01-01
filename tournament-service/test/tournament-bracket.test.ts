import { describe, expect, it } from 'vitest';
import {
  type BoardStatus,
  type Format,
  type Result,
  bestOfForRound,
  bracketMatches,
  canChangeResult,
  isValidResult,
  legsToWin,
  locate,
  nextMatch,
  outcome,
  roundCount,
  roundName,
  roundStart,
  winnerSide,
} from '../src/tournament-bracket';
import { toView } from '../src/tournament-view';
import { scoringOf, storedTournament, undrawnTournament } from './fakes';

/** 5 players in an 8-line draw, as makeDraw lays them out: byes on lines 1, 5 and 7. */
const FIVE = ['Ann', null, 'Bob', 'Cat', 'Dan', null, 'Eve', null];
const none = (count: number): (Result | null)[] => Array(count).fill(null);
const score = (top: number, bottom: number): Result => ({ top, bottom });

describe('bracket geometry', () => {
  it.each([
    [2, 1],
    [4, 2],
    [8, 3],
    [16, 4],
    [512, 9],
  ])('a bracket of %i lines has %i rounds', (size, rounds) => {
    expect(roundCount(size)).toBe(rounds);
  });

  it('numbers matches round by round', () => {
    expect([0, 1, 2, 3].map((round) => roundStart(round, 8))).toEqual([0, 4, 6, 7]);
    expect(roundStart(8, 512)).toBe(510);
  });

  it.each([
    [0, 0, 0],
    [3, 0, 3],
    [4, 1, 0],
    [5, 1, 1],
    [6, 2, 0],
  ])('match %i of 8 lines is in round %i at place %i', (index, round, position) => {
    expect(locate(index, 8)).toEqual({ round, position });
  });

  it("sends each match's winner to the next round's match, the final's nowhere", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((index) => nextMatch(index, 8))).toEqual([4, 4, 5, 5, 6, 6, null]);
    expect([0, 1, 2].map((index) => nextMatch(index, 4))).toEqual([2, 2, null]);
    expect(nextMatch(509, 512)).toBe(510);
    expect(nextMatch(510, 512)).toBeNull();
  });
});

describe('round names and formats', () => {
  it('counts back from the final, then names rounds by the players left', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map((round) => roundName(round, 9))).toEqual([
      'Last 512',
      'Last 256',
      'Last 128',
      'Last 64',
      'Last 32',
      'Last 16',
      'Quarter-finals',
      'Semi-finals',
      'Final',
    ]);
    expect([0, 1].map((round) => roundName(round, 2))).toEqual(['Semi-finals', 'Final']);
  });

  const byRound: Format = { kind: 'byRound', earlierRounds: 3, quarterFinal: 5, semiFinal: 7, final: 9 };

  it('uses one best of throughout a fixed format', () => {
    expect([0, 1, 2, 3].map((round) => bestOfForRound({ kind: 'fixed', bestOf: 5 }, round, 4))).toEqual([5, 5, 5, 5]);
  });

  it('uses each round\'s own best of in a by-round format, earlier rounds sharing one', () => {
    expect([0, 1, 2, 3, 4].map((round) => bestOfForRound(byRound, round, 5))).toEqual([3, 3, 5, 7, 9]);
    expect([0, 1].map((round) => bestOfForRound(byRound, round, 2))).toEqual([7, 9]);
  });
});

describe('results', () => {
  it('needs half the legs, rounded up, to win', () => {
    expect([1, 3, 7, 31].map(legsToWin)).toEqual([1, 2, 4, 16]);
  });

  it.each([
    [score(4, 0), 7, true],
    [score(4, 3), 7, true],
    [score(3, 4), 7, true],
    [score(0, 4), 7, true],
    [score(4, 4), 7, false],
    [score(5, 0), 7, false],
    [score(3, 2), 7, false],
    [score(0, 0), 7, false],
    [score(1, 0), 1, true],
    [score(0, 1), 1, true],
    [score(1, 1), 1, false],
    [score(16, 15), 31, true],
    [{ walkover: 'top' } as Result, 7, true],
    [{ walkover: 'bottom' } as Result, 1, true],
  ])('%j in a best of %i is possible: %s', (result, bestOf, valid) => {
    expect(isValidResult(result, bestOf)).toBe(valid);
  });

  it('goes to the player with more legs, or the one a walkover names', () => {
    expect(winnerSide(score(3, 1))).toBe('top');
    expect(winnerSide(score(1, 3))).toBe('bottom');
    expect(winnerSide({ walkover: 'top' })).toBe('top');
    expect(winnerSide({ walkover: 'bottom' })).toBe('bottom');
  });
});

describe('bracketMatches', () => {
  it('puts a player with a bye straight through, and leaves later players unknown until played', () => {
    expect(bracketMatches(FIVE, none(7))).toEqual([
      { index: 0, top: 'Ann', bottom: null, result: null, winner: 'top', state: 'bye' },
      { index: 1, top: 'Bob', bottom: 'Cat', result: null, winner: null, state: 'ready' },
      { index: 2, top: 'Dan', bottom: null, result: null, winner: 'top', state: 'bye' },
      { index: 3, top: 'Eve', bottom: null, result: null, winner: 'top', state: 'bye' },
      { index: 4, top: 'Ann', bottom: null, result: null, winner: null, state: 'waiting' },
      { index: 5, top: 'Dan', bottom: 'Eve', result: null, winner: null, state: 'ready' },
      { index: 6, top: null, bottom: null, result: null, winner: null, state: 'waiting' },
    ]);
  });

  it('handles a bye on either side', () => {
    expect(bracketMatches([null, 'Ann', 'Bob', 'Cat'], none(3))[0]).toEqual({
      index: 0,
      top: null,
      bottom: 'Ann',
      result: null,
      winner: 'bottom',
      state: 'bye',
    });
  });

  it('moves winners on to the slot their match feeds, top from the even match, bottom from the odd', () => {
    const results = none(7);
    results[1] = score(1, 3);
    results[5] = { walkover: 'bottom' };
    const matches = bracketMatches(FIVE, results);

    expect(matches[1]).toMatchObject({ result: score(1, 3), winner: 'bottom', state: 'played' });
    expect(matches[4]).toMatchObject({ top: 'Ann', bottom: 'Cat', state: 'ready' });
    expect(matches[5]).toMatchObject({ winner: 'bottom', state: 'played' });
    expect(matches[6]).toMatchObject({ top: null, bottom: 'Eve', state: 'waiting' });
  });

  it('ignores a stored result on a bye', () => {
    expect(bracketMatches(FIVE, [score(3, 0), ...none(6)])[0]).toMatchObject({ result: null, state: 'bye' });
  });

  it('plays out a whole tournament', () => {
    const matches = bracketMatches(['Ann', 'Bob', 'Cat', 'Dan'], [score(3, 2), score(0, 3), score(3, 1)]);
    expect(matches[2]).toEqual({ index: 2, top: 'Ann', bottom: 'Dan', result: score(3, 1), winner: 'top', state: 'played' });
    expect(outcome(matches)).toEqual({ status: 'complete', champion: 'Ann' });
  });
});

describe('canChangeResult', () => {
  it('allows a ready match, and not a bye or one still waiting for a player', () => {
    const matches = bracketMatches(FIVE, none(7));
    expect([0, 1, 4, 5, 6].map((index) => canChangeResult(matches, index))).toEqual([false, true, false, true, false]);
  });

  it('allows a played match until the match its winner went into has a result', () => {
    const results = [null, score(3, 0), null, null, null, score(3, 0), null];
    expect(canChangeResult(bracketMatches(FIVE, results), 1)).toBe(true);

    results[4] = score(3, 1);
    expect(canChangeResult(bracketMatches(FIVE, results), 1)).toBe(false);
    expect(canChangeResult(bracketMatches(FIVE, results), 5)).toBe(true);
  });

  it('always allows the final, once it has both players', () => {
    const matches = bracketMatches(['Ann', 'Bob', 'Cat', 'Dan'], [score(3, 2), score(0, 3), score(3, 1)]);
    expect(canChangeResult(matches, 2)).toBe(true);
  });
});

describe('outcome', () => {
  it('is upcoming before the draw', () => {
    expect(bracketMatches([], [])).toEqual([]);
    expect(outcome([])).toEqual({ status: 'upcoming', champion: null });
  });

  it('is in progress, with no champion, until the final has a result', () => {
    expect(outcome(bracketMatches(['Ann', 'Bob', 'Cat', 'Dan'], [score(3, 2), score(0, 3), null]))).toEqual({
      status: 'inProgress',
      champion: null,
    });
  });

  it("is complete when the final's winner is known, by walkover too", () => {
    expect(outcome(bracketMatches(['Ann', 'Bob', 'Cat', 'Dan'], [score(3, 2), score(0, 3), { walkover: 'bottom' }]))).toEqual({
      status: 'complete',
      champion: 'Dan',
    });
  });
});

describe('toView', () => {
  const tournament = storedTournament({
    lines: FIVE,
    results: none(7),
    playerCount: 5,
    format: { kind: 'byRound', earlierRounds: 3, quarterFinal: 5, semiFinal: 7, final: 9 },
    version: 4,
  });

  it('gives the tournament with its rounds, named, with their best of and matches, and no creator subject', () => {
    const view = toView(tournament, 'alice');

    expect(view).toEqual({
      tournamentId: tournament.tournamentId,
      name: 'Friday Knockout',
      venueKey: 'the-crown',
      venueName: 'The Crown',
      creatorName: 'Alice',
      isCreator: true,
      manage: { administrators: [{ adminId: 'creator', name: 'Alice', isCreator: true, isYou: true }], invitations: [] },
      createdAt: '2026-12-01T12:00:00.000Z',
      startsAt: '2026-12-01T19:00:00.000Z',
      format: tournament.format,
      playerCount: 5,
      status: 'inProgress',
      champion: null,
      version: 4,
      players: [],
      registration: null,
      rounds: [
        { name: 'Quarter-finals', bestOf: 5, matches: bracketMatches(FIVE, none(7)).slice(0, 4) },
        { name: 'Semi-finals', bestOf: 7, matches: bracketMatches(FIVE, none(7)).slice(4, 6) },
        { name: 'Final', bestOf: 9, matches: bracketMatches(FIVE, none(7)).slice(6) },
      ],
      scoring: null,
    });
    expect(JSON.stringify(view)).not.toContain('creatorSubject');
  });

  it('gives the players, in the order entered, and no rounds before the draw', () => {
    const view = toView(undrawnTournament({ players: ['Dan', 'Ann', 'Cat', 'Bob', 'Eve'] }), 'bob');

    expect(view).toMatchObject({ status: 'upcoming', champion: null, playerCount: 5, players: ['Dan', 'Ann', 'Cat', 'Bob', 'Eve'] });
    expect(view.rounds).toEqual([]);
  });

  it('tells anyone else they did not create it', () => {
    expect(toView(tournament, 'bob')).toMatchObject({ isCreator: false, manage: null });
  });

  it('gives the champion of a finished tournament', () => {
    const finished = storedTournament({ results: [score(3, 2), score(0, 3), score(3, 1)], status: 'complete', champion: 'Ann' });
    expect(toView(finished, 'bob')).toMatchObject({ status: 'complete', champion: 'Ann' });
  });
});

describe('toView of a tournament scored on boards', () => {
  const board = (n: number, change: Partial<BoardStatus> = {}): BoardStatus => ({
    board: n,
    paired: true,
    pairedAt: '2026-12-16T19:00:00.000Z',
    lastSeenAt: '2026-12-16T19:30:00.000Z',
    live: null,
    ...change,
  });
  const unpaired = (n: number) => ({ board: n, paired: false, pairedAt: null, lastSeenAt: null });
  const eight = { lines: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], playerCount: 8 };
  const matchesOf = (...args: Parameters<typeof toView>) => toView(...args).rounds.flatMap((round) => round.matches);

  it('says where each match is: waiting or live on a board, held, or none of them', () => {
    const scoring = scoringOf({ schedule: { 0: { board: 2, state: 'waiting' }, 1: { board: 1, state: 'live', attempt: 5 } }, held: [2] });
    const tournament = storedTournament({ ...eight, results: none(7), scoring });
    const live = { matchIndex: 1, attempt: 5, legs: { top: 1, bottom: 2 } };

    expect(matchesOf(tournament, 'bob', [board(2), board(1, { live })]).map((match) => match.schedule)).toEqual([
      { state: 'waiting', board: 2 },
      { state: 'live', board: 1, legs: { top: 1, bottom: 2 } },
      { state: 'held' },
      null,
      null,
      null,
      null,
    ]);
  });

  it("leaves out a live match's legs until its board's item has this start's", () => {
    const tournament = storedTournament({ scoring: scoringOf({ schedule: { 1: { board: 1, state: 'live', attempt: 5 } } }) });
    const earlier = { matchIndex: 1, attempt: 4, legs: { top: 1, bottom: 2 } };

    for (const boards of [[], [board(1)], [board(1, { live: earlier })], [board(2, { live: { ...earlier, attempt: 5 } })]]) {
      expect(matchesOf(tournament, 'bob', boards)[1]!.schedule).toEqual({ state: 'live', board: 1 });
    }
  });

  it('marks the matches with stats, and those corrected, while they have a result', () => {
    const scoring = scoringOf({ scored: [0], corrected: [1, 2] });
    const tournament = storedTournament({ results: [score(3, 0), score(3, 1), null], scoring });

    expect(matchesOf(tournament, 'bob').map(({ hasStats, corrected }) => ({ hasStats, corrected }))).toEqual([
      { hasStats: true, corrected: false },
      { hasStats: false, corrected: true },
      { hasStats: false, corrected: false },
    ]);
  });

  it('gives anyone the starting score and number of boards, before the draw too, and nothing else of the scoring', () => {
    const view = toView(undrawnTournament({ scoring: scoringOf({ startingScore: 301, boardCount: 3 }) }), 'bob');

    expect(view.scoring).toEqual({ startingScore: 301, boardCount: 3, liveViewing: false });
    expect(view).not.toHaveProperty('boards');
    const watched = toView(undrawnTournament({ scoring: scoringOf({ liveViewing: true }) }), 'bob');
    expect(watched.scoring).toMatchObject({ liveViewing: true });
  });

  it("gives the creator each open board's device, paired or not, and nothing for a draw-only tournament", () => {
    const { live: _, ...paired } = board(2);

    expect(toView(storedTournament({ scoring: scoringOf() }), 'alice', [board(2), board(3)]).boards).toEqual([unpaired(1), paired]);
    expect(toView(storedTournament(), 'alice')).not.toHaveProperty('boards');
  });

  it('gives a closed board too while a match is still live on it, in order', () => {
    const schedule = {
      0: { board: 1, state: 'waiting' as const },
      1: { board: 7, state: 'live' as const, attempt: 2 },
      2: { board: 5, state: 'live' as const, attempt: 3 },
    };
    const tournament = storedTournament({ ...eight, results: none(7), scoring: scoringOf({ boardCount: 1, schedule }) });

    expect(toView(tournament, 'alice').boards).toEqual([1, 5, 7].map(unpaired));
  });
});
