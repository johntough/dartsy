/*
 * Round the Board (spec: round-the-board): the player throws at double 1 until they hit it, then double 2, and so on
 * to double 20, in as few darts as possible. Each dart is entered as a hit or a miss. Pure functions: the hook
 * (use-round-the-board.ts) keeps the game in local storage and sends it to match-engine when it's finished.
 */

/** Doubles 1 to 20, in order. */
export const DOUBLES = 20;

/**
 * The most darts the game accepts at one double, as match-engine does. The 100th dart at a double has to be the hit:
 * the 99th miss is the last one allowed.
 */
export const MAX_DARTS_PER_DOUBLE = 100;

export interface RoundTheBoardGame {
  /** Made when the game starts, so the server stores a game sent twice only once. */
  gameId: string;
  /** Darts thrown at each double hit so far, double 1 first. Each includes the hit, so each is at least 1. */
  completed: number[];
  /** Darts thrown so far at the double being aimed at: all misses. */
  current: number;
}

export function newGame(gameId: string): RoundTheBoardGame {
  return { gameId, completed: [], current: 0 };
}

export function isFinished(game: RoundTheBoardGame): boolean {
  return game.completed.length === DOUBLES;
}

/** The double being aimed at, 1 to 20; null once the game is finished. */
export function targetDouble(game: RoundTheBoardGame): number | null {
  return isFinished(game) ? null : game.completed.length + 1;
}

/** Whether another miss can be entered: not once the game is finished, nor at a double's 100th dart. */
export function canMiss(game: RoundTheBoardGame): boolean {
  return !isFinished(game) && game.current < MAX_DARTS_PER_DOUBLE - 1;
}

/** A dart that missed the target. Changes nothing when no miss can be entered. */
export function miss(game: RoundTheBoardGame): RoundTheBoardGame {
  return canMiss(game) ? { ...game, current: game.current + 1 } : game;
}

/** A dart that hit the target: on to the next double, or the end of the game after double 20. */
export function hit(game: RoundTheBoardGame): RoundTheBoardGame {
  if (isFinished(game)) return game;
  return { ...game, completed: [...game.completed, game.current + 1], current: 0 };
}

/** Whether there's a dart to undo: any dart before the game is finished. */
export function canUndo(game: RoundTheBoardGame): boolean {
  return !isFinished(game) && totalDarts(game) > 0;
}

/**
 * Takes back the last dart: a miss at the target, or else the hit that finished the double before, which becomes the
 * target again with the misses thrown at it. Changes nothing when there's nothing to undo.
 */
export function undo(game: RoundTheBoardGame): RoundTheBoardGame {
  if (!canUndo(game)) return game;
  if (game.current > 0) return { ...game, current: game.current - 1 };
  return { ...game, completed: game.completed.slice(0, -1), current: game.completed.at(-1)! - 1 };
}

export function totalDarts(game: RoundTheBoardGame): number {
  return game.completed.reduce((total, darts) => total + darts, game.current);
}

/** Hits per dart thrown, as a percentage to one decimal place: e.g. "20.0%" for 20 hits in 100 darts; "0.0%" for none. */
export function percentage(hits: number, darts: number): string {
  const rate = darts === 0 ? 0 : (hits / darts) * 100;
  return `${rate.toFixed(1)}%`;
}

/** The game's doubles hit per dart thrown: e.g. "20.0%" for all 20 in 100 darts. */
export function successRate(game: RoundTheBoardGame): string {
  return percentage(game.completed.length, totalDarts(game));
}

/** POST /practice/roundTheBoard's body, for a finished game. */
export function roundTheBoardRequest(game: RoundTheBoardGame): { gameId: string; dartsPerDouble: number[] } {
  return { gameId: game.gameId, dartsPerDouble: [...game.completed] };
}
