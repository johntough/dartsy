import { z } from 'zod';
import { logger } from './config';

/*
 * Round the Board (spec: round-the-board): a player throws at double 1 until they hit it, then double 2, and so on to
 * double 20. The game runs in the browser, which sends it here once it's finished. This service checks it and
 * publishes it to the round-the-board-complete queue; match-completion-service keeps it in the player's history
 * (match-completion-service/src/round-the-board.ts reads the message, with the same rules).
 */

/** Doubles 1 to 20, in order. */
export const DOUBLES = 20;

/** A sanity cap on the darts at one double (D7): no real attempt needs more. */
export const MAX_DARTS_PER_DOUBLE = 100;

/** POST /practice/roundTheBoard. Unknown keys are dropped: the player is always the caller, never the body. */
export const RoundTheBoardRequestSchema = z.object({
  /** Made by the browser when the game starts, so a resend of the same game is stored once. */
  gameId: z.uuid(),
  /** Darts thrown at each double, double 1 first. Each count includes the dart that hit, so it's at least 1. */
  dartsPerDouble: z.array(z.number().int().min(1).max(MAX_DARTS_PER_DOUBLE)).length(DOUBLES),
});

export type RoundTheBoardRequest = z.infer<typeof RoundTheBoardRequestSchema>;

/** The message match-completion-service reads. */
export interface RoundTheBoardMessage {
  idpSubject: string;
  gameId: string;
  dartsPerDouble: number[];
}

export interface RoundTheBoardPublisher {
  publishRoundTheBoardComplete(message: RoundTheBoardMessage): Promise<void>;
}

export class RoundTheBoardService {
  constructor(private readonly publisher: RoundTheBoardPublisher) {}

  /** Publishes the caller's finished game. Nothing is stored here: the game was played in the browser. */
  async complete(subject: string, request: RoundTheBoardRequest): Promise<void> {
    const message: RoundTheBoardMessage = {
      idpSubject: subject,
      gameId: request.gameId,
      dartsPerDouble: request.dartsPerDouble,
    };
    await this.publisher.publishRoundTheBoardComplete(message);
    logger.info(`Round the Board game ${request.gameId} completed`, { gameId: request.gameId });
  }
}
