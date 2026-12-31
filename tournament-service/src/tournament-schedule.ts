import { type BracketMatch, type Result, type ScheduleEntry, type Scoring, boardNumbers, nextMatch } from './tournament-bracket';

/*
 * Which match is on which board (spec: tournament-board-scoring, Scheduling, D9-D11). Pure. reschedule runs in every save
 * of a scored tournament, after whatever the save changes, so the schedule always follows from the results, the board
 * count and what the organiser has put on hold.
 */

/** Where the organiser sends a match: back in the queue, on hold, or to a board. */
export type Destination = 'queue' | 'hold' | { board: number };

/**
 * The schedule brought up to date. A match that isn't ready any more (it has a result, or lost a player) leaves its
 * board or the held list, and so does a waiting match on a closed board; a live one there plays on. Then each free
 * board, lowest first, gets the next ready match, in round order and from the top.
 */
export function reschedule(matches: readonly BracketMatch[], scoring: Scoring): Scoring {
  const { schedule, held } = stillReady(matches, scoring);
  const taken = new Set(Object.values(schedule).map((entry) => entry.board));
  const free = boardNumbers(scoring.boardCount).filter((board) => !taken.has(board));
  // In match order, which is round order and then top to bottom.
  const queue = matches.filter(({ state, index }) => state === 'ready' && !(index in schedule) && !held.includes(index)).map(({ index }) => index);
  for (const [place, board] of free.entries()) {
    const index = queue[place];
    if (index !== undefined) schedule[index] = { board, state: 'waiting' };
  }
  return { ...scoring, schedule, held };
}

/** What's on the boards and on hold, without the matches that aren't ready any more or are waiting on a closed board. */
export function stillReady(matches: readonly BracketMatch[], scoring: Scoring): Pick<Scoring, 'schedule' | 'held'> {
  const ready = new Set(matches.filter((match) => match.state === 'ready').map((match) => match.index));
  const schedule = Object.fromEntries(
    Object.entries(scoring.schedule).filter(
      ([index, entry]) => ready.has(Number(index)) && (entry.state === 'live' || entry.board <= scoring.boardCount),
    ),
  );
  return { schedule, held: scoring.held.filter((index) => ready.has(index)) };
}

/**
 * The organiser moves a ready match (D5): undefined if it can't go there. Putting a live match on hold abandons it, and
 * nothing else can be done to one. A match moved to a board where another is waiting swaps with it; if it wasn't on a
 * board itself, the other goes back to the queue. The result still needs rescheduling.
 */
export function moveMatch(scoring: Scoring, index: number, to: Destination): Scoring | undefined {
  const { [index]: entry, ...others } = scoring.schedule;
  const held = scoring.held.filter((other) => other !== index);
  if (to === 'hold') return { ...scoring, schedule: others, held: [...held, index] };
  if (entry?.state === 'live') return undefined;
  // Only a held match has a queue to go back to: one waiting on a board would be put straight back on it.
  if (to === 'queue') return scoring.held.includes(index) ? { ...scoring, held } : undefined;
  if (to.board > scoring.boardCount) return undefined;

  const there = Object.entries(others).find(([, other]) => other.board === to.board);
  if (there?.[1].state === 'live') return undefined;
  const schedule: Record<string, ScheduleEntry> = { ...others, [index]: { board: to.board, state: 'waiting' } };
  if (there !== undefined) {
    if (entry === undefined) delete schedule[there[0]];
    else schedule[there[0]] = entry;
  }
  return { ...scoring, schedule, held };
}

/**
 * Whether boards stop a result being entered, changed or cleared by hand (D10): the match is being played, so it must
 * be abandoned first; or the match its winner went on to is, with that player in it.
 */
export function isLocked(scoring: Scoring, index: number, size: number): boolean {
  const next = nextMatch(index, size);
  // Stryker disable next-line ConditionalExpression: no entry is keyed null, so without this the final is the same.
  return isLive(scoring, index) || (next !== null && isLive(scoring, next));
}

export function isLive(scoring: Scoring, index: number): boolean {
  return scoring.schedule[index]?.state === 'live';
}

/**
 * The organiser replaces a match's result by hand (D11). If a board scored it, its stats no longer match its result:
 * it's marked as corrected, and the caller deletes them. Entering the very same legs corrects nothing.
 */
export function correctResult(scoring: Scoring, index: number, before: Result | null, after: Result | null): Scoring {
  if (!scoring.scored.includes(index) || sameLegs(before, after)) return scoring;
  return {
    ...scoring,
    scored: scoring.scored.filter((other) => other !== index),
    corrected: [...scoring.corrected, index],
  };
}

function sameLegs(a: Result | null, b: Result | null): boolean {
  if (a === null || b === null || 'walkover' in a || 'walkover' in b) return false;
  return a.top === b.top && a.bottom === b.bottom;
}

/** A waiting match starts on its board. The match must be waiting. */
export function startOnBoard(scoring: Scoring, index: number, attempt: number): Scoring {
  const { board } = scoring.schedule[index]!;
  return { ...scoring, schedule: { ...scoring.schedule, [index]: { board, state: 'live', attempt } } };
}

/**
 * A live match's result came from its board, so it has stats, even if an earlier result was corrected. With its result
 * stored too, rescheduling takes it off the board.
 */
export function scoredOnBoard(scoring: Scoring, index: number): Scoring {
  return {
    ...scoring,
    scored: [...scoring.scored, index],
    corrected: scoring.corrected.filter((other) => other !== index),
  };
}

/** What a board has to show (D7). Besides a match: what it's waiting for, or that it has nothing more to wait for. */
export type BoardState =
  | { state: 'next'; matchIndex: number }
  | { state: 'live'; matchIndex: number; attempt: number }
  | { state: 'waiting' | 'allComplete' | 'closed' | 'notDrawn' };

/**
 * A live match is finished even on a closed board (R14). allComplete can change: the organiser may move a match here,
 * or clear a result.
 */
export function boardState(matches: readonly BracketMatch[], scoring: Scoring, board: number): BoardState {
  const here = Object.entries(scoring.schedule).find(([, entry]) => entry.board === board);
  if (here !== undefined) {
    const matchIndex = Number(here[0]);
    const entry = here[1];
    return entry.state === 'live' ? { state: 'live', matchIndex, attempt: entry.attempt } : { state: 'next', matchIndex };
  }
  if (isClosed(scoring, board)) return { state: 'closed' };
  // Before the next check, which would find no match left to play.
  if (matches.length === 0) return { state: 'notDrawn' };
  const unplaced = matches.some(
    ({ index, state }) => (state === 'ready' || state === 'waiting') && !(index in scoring.schedule),
  );
  return { state: unplaced ? 'waiting' : 'allComplete' };
}

/** A board above the count, once it has finished any match that was live on it (R14). */
export function isClosed(scoring: Scoring, board: number): boolean {
  return board > scoring.boardCount && !Object.values(scoring.schedule).some((entry) => entry.board === board);
}
