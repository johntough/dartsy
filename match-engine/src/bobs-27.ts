import { z } from 'zod';
import { logger } from './config';

/*
 * Bob's 27 (spec: bobs-27): from 27 points, three darts at each double, 1 to 20, then the bullseye. Each hit adds the
 * target's value; a round with no hits takes it off once. On 0 or below, the game is over. The game runs in the browser,
 * which sends it here once it's finished. This service checks it and publishes it to the round-the-board-complete
 * queue; match-completion-service works out its score and keeps it in the player's history
 * (match-completion-service/src/bobs-27.ts, with the same rules: the publisher's contract test checks they agree).
 */

export const START_SCORE = 27;
/** Doubles 1 to 20, then the bullseye. */
export const ROUNDS = 21;
export const DARTS_PER_ROUND = 3;

/** Over, on 0 or below. A score is always odd (27, then only even changes), so it's never exactly 0. */
// Stryker disable next-line EqualityOperator: < 0 can't differ, as the score is never 0.
const isBust = (score: number) => score <= 0;

/** Whether the hits in each round are a finished game: one that ends with its first bust, or after the bullseye. */
export function isFinishedGame(hitsPerDouble: number[]): boolean {
  let score = START_SCORE;
  for (const [index, hits] of hitsPerDouble.entries()) {
    if (isBust(score)) return false;
    // The double's value. The bullseye's isn't needed: the game ends there, whatever it leaves.
    const value = 2 * (index + 1);
    score += hits === 0 ? -value : hits * value;
  }
  return isBust(score) || hitsPerDouble.length === ROUNDS;
}

/** POST /practice/bobs27. Unknown keys are dropped: the player is always the caller, and the score is worked out. */
export const Bobs27RequestSchema = z.object({
  /** Made by the browser when the game starts, so a resend of the same game is stored once. */
  gameId: z.uuid(),
  /** Darts that hit in each round played, double 1 first and the bullseye last. */
  hitsPerDouble: z
    .array(z.number().int().min(0).max(DARTS_PER_ROUND))
    .max(ROUNDS)
    .refine(isFinishedGame, 'must be a finished game'),
});

export type Bobs27Request = z.infer<typeof Bobs27RequestSchema>;

/** The message match-completion-service reads. `game` tells it from Round the Board's, on the same queue (D9). */
export interface Bobs27Message {
  game: 'bobs27';
  idpSubject: string;
  gameId: string;
  hitsPerDouble: number[];
}

export interface Bobs27Publisher {
  publishBobs27Complete(message: Bobs27Message): Promise<void>;
}

export class Bobs27Service {
  constructor(private readonly publisher: Bobs27Publisher) {}

  /** Publishes the caller's finished game. Nothing is stored here: the game was played in the browser. */
  async complete(subject: string, request: Bobs27Request): Promise<void> {
    await this.publisher.publishBobs27Complete({
      game: 'bobs27',
      idpSubject: subject,
      gameId: request.gameId,
      hitsPerDouble: request.hitsPerDouble,
    });
    logger.info(`Bob's 27 game ${request.gameId} completed`, { gameId: request.gameId });
  }
}
