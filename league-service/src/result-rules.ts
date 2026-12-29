import type { Fixture } from './fixture-rules';

/*
 * Which results can be entered (spec: leagues, D22, D27, D28).
 */

/** The most 180s, checkouts and best legs in one match, together. */
export const MAX_ENTRIES = 40;

export interface Score {
  home: number;
  away: number;
}

/** What's entered for one match. A player is a name, as typed: they needn't have an account. */
export interface MatchResult {
  score: Score;
  oneEighties: { teamId: string; player: string; count: number }[];
  checkouts: { teamId: string; player: string; score: number }[];
  bestLegs: { teamId: string; player: string; darts: number }[];
}

/** Scores up to 170 that no three darts ending on a double can take out. */
const IMPOSSIBLE_CHECKOUTS = [159, 162, 163, 165, 166, 168, 169];

export function isCheckout(score: number): boolean {
  return score >= 2 && score <= 170 && !IMPOSSIBLE_CHECKOUTS.includes(score);
}

/**
 * Whether a match can end this way: won, by more than half the games, or drawn at exactly half. That takes both the
 * leagues that stop once a match is won and those that play every game.
 */
export function isFinalScore({ home, away }: Score, bestOf: number): boolean {
  if (home + away > bestOf) return false;
  const half = bestOf / 2;
  return Math.max(home, away) > half || (home === half && away === half);
}

/** What's wrong with a fixture's result, or undefined if it can be saved. */
export function resultError(result: MatchResult, fixture: Pick<Fixture, 'homeId' | 'awayId'>, bestOf: number): string | undefined {
  if (!isFinalScore(result.score, bestOf)) return `${result.score.home}-${result.score.away} can't end a best of ${bestOf}`;
  const entries = [...result.oneEighties, ...result.checkouts, ...result.bestLegs];
  if (entries.length > MAX_ENTRIES) return `More than ${MAX_ENTRIES} entries`;
  if (entries.some(({ teamId }) => teamId !== fixture.homeId && teamId !== fixture.awayId)) return 'A player is in neither team';
  return undefined;
}
