/*
 * Bob's 27 (spec: bobs-27): from 27 points, three darts at each double, 1 to 20, then the bullseye. Each hit adds the
 * target's value; a round with no hits takes it off once. On 0 or below, the game is over: a bust. Each round is
 * entered as its number of hits. Pure functions: the hook (use-bobs-27.ts) keeps the game and sends it when it's
 * finished. match-engine and match-completion-service have the same rules, as the contract tests check.
 */

export const START_SCORE = 27;
/** Doubles 1 to 20, then the bullseye. */
export const ROUNDS = 21;
export const DARTS_PER_ROUND = 3;
const BULLSEYE = 50;

export interface Bobs27Game {
  /** Made when the game starts, so the server stores a game sent twice only once. */
  gameId: string;
  /** Darts that hit in each round so far, double 1 first. */
  hits: number[];
}

/** A round played: what was hit, the points it made or cost, and the score after it. */
export interface Round {
  /** 1 to 21. */
  round: number;
  hits: number;
  points: number;
  score: number;
}

export function newGame(gameId: string): Bobs27Game {
  return { gameId, hits: [] };
}

/** What a hit in a round adds, and a round with none takes off: the double's value, or the bullseye's. */
export function roundValue(round: number): number {
  return round === ROUNDS ? BULLSEYE : 2 * round;
}

/** Each round played, in order, with the running score. */
export function roundsOf(hitsPerDouble: readonly number[]): Round[] {
  let score = START_SCORE;
  return hitsPerDouble.map((hits, index) => {
    const round = index + 1;
    const points = hits === 0 ? -roundValue(round) : hits * roundValue(round);
    score += points;
    return { round, hits, points, score };
  });
}

/** The score after the rounds played. */
export function scoreOf(hitsPerDouble: readonly number[]): number {
  return roundsOf(hitsPerDouble).at(-1)?.score ?? START_SCORE;
}

/** Whether a score is a bust. A score is always odd (27, then only even changes), so it's never exactly 0. */
export function isBust(score: number): boolean {
  // Stryker disable next-line EqualityOperator: < 0 can't differ, as the score is never 0.
  return score <= 0;
}

/** Whether a game could have had these rounds: none after a bust. */
export function isPossible(hitsPerDouble: readonly number[]): boolean {
  return roundsOf(hitsPerDouble.slice(0, -1)).every(({ score }) => !isBust(score));
}

export function isFinished(game: Bobs27Game): boolean {
  return game.hits.length === ROUNDS || isBust(scoreOf(game.hits));
}

/** The round being thrown, 1 to 21; null once the game is finished. */
export function currentRound(game: Bobs27Game): number | null {
  return isFinished(game) ? null : game.hits.length + 1;
}

/** Enters the round being thrown, by its number of hits. Changes nothing once the game is finished. */
export function enterRound(game: Bobs27Game, hits: number): Bobs27Game {
  return isFinished(game) ? game : { ...game, hits: [...game.hits, hits] };
}

/** Whether there's a round to undo: any before the game is finished. */
export function canUndo(game: Bobs27Game): boolean {
  return !isFinished(game) && game.hits.length > 0;
}

/** Takes back the last round. Changes nothing when there's nothing to undo. */
export function undo(game: Bobs27Game): Bobs27Game {
  return canUndo(game) ? { ...game, hits: game.hits.slice(0, -1) } : game;
}

/** A finished game's grade, by its score. Not stored: a change to the bands changes past games' grades too (D12). */
export function gradeOf(score: number): string {
  if (isBust(score)) return "Off day";
  if (score < 100) return "Improving";
  if (score < 200) return "Consistent";
  if (score < 600) return "Strong";
  return "Elite";
}

/** A round's target, in full: "Double 7", or "Bullseye". */
export function targetName(round: number): string {
  return round === ROUNDS ? "Bullseye" : `Double ${round}`;
}

/** A score as shown, with a proper minus sign: "187", "−3". */
export function formatScore(score: number): string {
  return String(score).replace("-", "−");
}

/** A round's points as shown: "+14", "−10". */
export function formatPoints(points: number): string {
  // Stryker disable next-line EqualityOperator: >= 0 can't differ, as no round is worth 0.
  return points > 0 ? `+${points}` : formatScore(points);
}

/** "1 hit", "2 hits", "0 hits". */
export function formatHits(hits: number): string {
  return hits === 1 ? "1 hit" : `${hits} hits`;
}

/** Every dart that hit, over the game. */
export function totalHits(hitsPerDouble: readonly number[]): number {
  return hitsPerDouble.reduce((total, hits) => total + hits, 0);
}

/** POST /practice/bobs27's body, for a finished game. The server works out the score. */
export function bobs27Request(game: Bobs27Game): { gameId: string; hitsPerDouble: number[] } {
  return { gameId: game.gameId, hitsPerDouble: [...game.hits] };
}
