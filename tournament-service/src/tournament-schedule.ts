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
  const ready = new Set(matches.filter((match) => match.state === 'ready').map((match) => match.index));
  const schedule = Object.fromEntries(
    Object.entries(scoring.schedule).filter(
      ([index, entry]) => ready.has(Number(index)) && (entry.state === 'live' || entry.board <= scoring.boardCount),
    ),
  );
  const held = scoring.held.filter((index) => ready.has(index));

  const taken = new Set(Object.values(schedule).map((entry) => entry.board));
  const free = boardNumbers(scoring.boardCount).filter((board) => !taken.has(board));
  // In match order, which is round order and then top to bottom.
  const queue = [...ready].filter((index) => !(index in schedule) && !held.includes(index));
  for (const [place, board] of free.entries()) {
    const index = queue[place];
    if (index !== undefined) schedule[index] = { board, state: 'waiting' };
  }
  return { ...scoring, schedule, held };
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
