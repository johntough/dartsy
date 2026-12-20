import { z } from 'zod';
import { logger } from './config';

/*
 * 121 Finish (spec: 121-finish): up to nine darts to check out a target, from 121. A checkout moves it up 1, a miss down
 * 1 but never below the base, which is the last target checked out with three darts or that was a multiple of 5. It ends
 * when 170 is checked out, or when the player finishes. The game runs in the browser, which sends it here once it's
 * finished. This service checks it and publishes it to the round-the-board-complete queue; match-completion-service
 * works out its highest checkout and keeps it in the player's history (match-completion-service/src/finish-121.ts, with
 * the same rules: the publisher's contract test checks they agree).
 */

/** The target a game starts on, and the lowest its base can be. */
export const START_TARGET = 121;
/** Checking this out completes the game. */
export const LAST_TARGET = 170;
export const MAX_ATTEMPTS = 500;
/** An attempt that didn't check out. The others are the darts it was checked out within: 3, 6 or 9. */
const MISSED = 0;
/** The targets from 121 to 170 that three darts can't check out. */
const NO_THREE_DART_CHECKOUT = [159, 162, 163, 165, 166, 168, 169];

/**
 * Whether a game can have these attempts: no three-dart checkout of a target that has none, and nothing after 170 was
 * checked out. It may stop anywhere, as the player can finish early (D1).
 */
export function isPossibleGame(attempts: number[]): boolean {
  let target = START_TARGET;
  let base = START_TARGET;
  for (const result of attempts) {
    if (target > LAST_TARGET || (result === 3 && NO_THREE_DART_CHECKOUT.includes(target))) return false;
    if (result === MISSED) {
      target = Math.max(base, target - 1);
    } else {
      if (result === 3 || target % 5 === 0) base = target;
      target += 1;
    }
  }
  return true;
}

/** POST /practice/finish121. Unknown keys are dropped: the player is always the caller, and the result is worked out. */
export const Finish121RequestSchema = z.object({
  /** Made by the browser when the game starts, so a resend of the same game is stored once. */
  gameId: z.uuid(),
  /** Each attempt, in order: 0 for a miss, or the darts it was checked out within. */
  attempts: z
    .array(z.literal([MISSED, 3, 6, 9]))
    .min(1)
    .max(MAX_ATTEMPTS)
    .refine(isPossibleGame, 'must be a possible game'),
});

export type Finish121Request = z.infer<typeof Finish121RequestSchema>;

/** The message match-completion-service reads. `game` tells it from the others on the same queue (D9). */
export interface Finish121Message {
  game: 'finish121';
  idpSubject: string;
  gameId: string;
  attempts: number[];
}

export interface Finish121Publisher {
  publishFinish121Complete(message: Finish121Message): Promise<void>;
}

export class Finish121Service {
  constructor(private readonly publisher: Finish121Publisher) {}

  /** Publishes the caller's finished game. Nothing is stored here: the game was played in the browser. */
  async complete(subject: string, request: Finish121Request): Promise<void> {
    await this.publisher.publishFinish121Complete({
      game: 'finish121',
      idpSubject: subject,
      gameId: request.gameId,
      attempts: request.attempts,
    });
    logger.info(`121 Finish game ${request.gameId} completed`, { gameId: request.gameId });
  }
}
