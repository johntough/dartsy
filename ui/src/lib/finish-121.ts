import { dartsToFinish } from "@/lib/bot/strategy";

/*
 * 121 Finish (spec: 121-finish): up to nine darts to check out a target, from 121. A checkout moves it up 1, a miss down
 * 1 but never below the base, which is the last target checked out with three darts or that was a multiple of 5. It ends
 * when 170 is checked out, or when the player finishes. Each attempt is entered as how it went. Pure functions: the hook
 * (use-finish-121.ts) keeps the game and sends it when it's finished. match-engine and match-completion-service have the
 * same rules, as the contract tests check.
 */

/** The target a game starts on, and the lowest its base can be. */
export const START_TARGET = 121;
/** Checking this out completes the game. */
export const LAST_TARGET = 170;
export const MAX_ATTEMPTS = 500;
/** An attempt that didn't check out. */
export const MISSED = 0;
/** How an attempt can go, as the player is offered them: the darts it was checked out within, or a miss. */
export const RESULTS: readonly number[] = [3, 6, 9, MISSED];

export interface Finish121Game {
  /** Made when the game starts, so the server stores a game sent twice only once. */
  gameId: string;
  /** Each attempt so far: 0 for a miss, or the darts it was checked out within, 3, 6 or 9. */
  attempts: number[];
  /** Whether the player has finished it. One that checked out 170 is finished without. */
  finished: boolean;
}

/** What's being thrown at, and the target a miss can't take it below. */
export interface Standing {
  target: number;
  base: number;
}

/** A checkout, and the attempts it took: every one up to and including the first that checked it out. */
export interface Checkout {
  checkout: number;
  attempts: number;
}

export function newGame(gameId: string): Finish121Game {
  return { gameId, attempts: [], finished: false };
}

/** Where an attempt leaves the player. */
export function after({ target, base }: Standing, result: number): Standing {
  if (result === MISSED) return { target: Math.max(base, target - 1), base };
  return { target: target + 1, base: result === 3 || target % 5 === 0 ? target : base };
}

/** Where the attempts so far have left the player. After 170 is checked out, the target is past it. */
export function standingOf(attempts: readonly number[]): Standing {
  return attempts.reduce(after, { target: START_TARGET, base: START_TARGET });
}

/** What each attempt was at, in order. */
export function targetsOf(attempts: readonly number[]): number[] {
  let standing = standingOf([]);
  return attempts.map((result) => {
    const { target } = standing;
    standing = after(standing, result);
    return target;
  });
}

/** The highest checkout, and the attempts it took; null with none. */
export function highestOf(attempts: readonly number[]): Checkout | null {
  return targetsOf(attempts).reduce<Checkout | null>(
    (highest, target, index) =>
      attempts[index] !== MISSED && (highest === null || target > highest.checkout)
        ? { checkout: target, attempts: index + 1 }
        : highest,
    null,
  );
}

/** Whether an attempt at a target can go this way: some can't be checked out with three darts. */
export function canResult(target: number, result: number): boolean {
  return result !== 3 || dartsToFinish(target) !== undefined;
}

/** Whether a game could have had these attempts: none after 170 was checked out, or that can't go that way. */
export function isPossible(attempts: readonly number[]): boolean {
  return targetsOf(attempts).every((target, index) => target <= LAST_TARGET && canResult(target, attempts[index]!));
}

/** Whether the game went all the way: 170 checked out. */
export function isCompleted(attempts: readonly number[]): boolean {
  return standingOf(attempts).target > LAST_TARGET;
}

export function isFinished(game: Finish121Game): boolean {
  return game.finished || isCompleted(game.attempts);
}

/** Whether there's room for another attempt. */
export function canAttempt(game: Finish121Game): boolean {
  return !isFinished(game) && game.attempts.length < MAX_ATTEMPTS;
}

/** Enters how an attempt went. Changes nothing if it can't have gone that way, or there's no room for another. */
export function enterAttempt(game: Finish121Game, result: number): Finish121Game {
  if (!canAttempt(game) || !canResult(standingOf(game.attempts).target, result)) return game;
  return { ...game, attempts: [...game.attempts, result] };
}

/** Whether there's an attempt to undo, or a game to finish: any attempt, before the game is finished. */
export function hasAttempt(game: Finish121Game): boolean {
  return !isFinished(game) && game.attempts.length > 0;
}

/** Takes back the last attempt. Changes nothing when there's nothing to undo. */
export function undo(game: Finish121Game): Finish121Game {
  return hasAttempt(game) ? { ...game, attempts: game.attempts.slice(0, -1) } : game;
}

/** Ends the game where it is. Changes nothing before the first attempt: there'd be nothing to save. */
export function finish(game: Finish121Game): Finish121Game {
  return hasAttempt(game) ? { ...game, finished: true } : game;
}

/** A result as shown: "3 darts", "Within 6", "Missed". */
export function formatResult(result: number): string {
  if (result === MISSED) return "Missed";
  return result === 3 ? "3 darts" : `Within ${result}`;
}

/** "1 attempt", "10 attempts". */
export function formatAttempts(attempts: number): string {
  return attempts === 1 ? "1 attempt" : `${attempts} attempts`;
}

/** POST /practice/finish121's body, for a finished game. The server works out the highest checkout. */
export function finish121Request(game: Finish121Game): { gameId: string; attempts: number[] } {
  return { gameId: game.gameId, attempts: [...game.attempts] };
}
