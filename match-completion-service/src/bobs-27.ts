import type { PutCommandInput, UpdateCommandInput } from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { logger } from './config';
import { BEST_GAME_ID } from './round-the-board';

/*
 * Bob's 27 (spec: bobs-27): from 27 points, three darts at each double, 1 to 20, then the bullseye. Each hit adds the
 * target's value; a round with no hits takes it off once. On 0 or below, the game is over. match-engine publishes each
 * finished game to the round-the-board-complete queue, beside Round the Board's (match-engine/src/bobs-27.ts); this
 * works out its score and keeps it in the player's Bob's 27 history.
 */

export const START_SCORE = 27;
/** Doubles 1 to 20, then the bullseye. */
export const ROUNDS = 21;
export const DARTS_PER_ROUND = 3;
const BULLSEYE = 50;

/** Over, on 0 or below. A score is always odd (27, then only even changes), so it's never exactly 0. */
// Stryker disable next-line EqualityOperator: < 0 can't differ, as the score is never 0.
const isBust = (score: number) => score <= 0;

/**
 * The score a finished game ended on, from the hits in each round: null if they aren't a finished game, one that ends
 * with its first bust or after the bullseye.
 */
export function finalScore(hitsPerDouble: number[]): number | null {
  let score = START_SCORE;
  for (const [index, hits] of hitsPerDouble.entries()) {
    if (isBust(score)) return null;
    const value = index === ROUNDS - 1 ? BULLSEYE : 2 * (index + 1);
    score += hits === 0 ? -value : hits * value;
  }
  return isBust(score) || hitsPerDouble.length === ROUNDS ? score : null;
}

/** What marks a Bob's 27 message on the queue it shares: a message with no `game` is Round the Board's (D9). */
export const BOBS_27_GAME = 'bobs27';

export function isBobs27Message(body: unknown): boolean {
  return z.object({ game: z.literal(BOBS_27_GAME) }).safeParse(body).success;
}

/** The message match-engine publishes. One this can't read is retried and then dead-lettered, not stored wrongly. */
export const Bobs27MessageSchema = z.object({
  game: z.literal(BOBS_27_GAME),
  idpSubject: z.string().min(1),
  gameId: z.uuid(),
  /** Darts that hit in each round played, double 1 first and the bullseye last. */
  hitsPerDouble: z
    .array(z.number().int().min(0).max(DARTS_PER_ROUND))
    .max(ROUNDS)
    .refine((hits) => finalScore(hits) !== null, 'must be a finished game'),
});

export type Bobs27Message = z.infer<typeof Bobs27MessageSchema>;

/** One finished game in the bobs-27-history table, keyed by idpSubject and gameId. */
export interface Bobs27Item {
  idpSubject: string;
  gameId: string;
  /** ISO-8601, UTC: the sort key of the table's byCompletedAt index. */
  completedAt: string;
  score: number;
  hitsPerDouble: number[];
  version: typeof ITEM_VERSION;
}

const ITEM_VERSION = 1;

/** The Bob's 27 history table, write only. */
export interface Bobs27Repository {
  /** Stores the item unless the user already has this game. Returns false, changing nothing, if they had. */
  save(item: Bobs27Item): Promise<boolean>;
  /** Makes `score` the user's personal best if it's higher than their best so far. Returns whether it was. */
  recordBest(idpSubject: string, score: number): Promise<boolean>;
}

export function toBobs27Item(message: Bobs27Message, completed: string): Bobs27Item {
  return {
    idpSubject: message.idpSubject,
    gameId: message.gameId,
    completedAt: completed,
    // Never null: the message's schema refuses a game that isn't finished.
    score: finalScore(message.hitsPerDouble)!,
    hitsPerDouble: message.hitsPerDouble,
    version: ITEM_VERSION,
  };
}

/** The put DynamoDbBobs27Repository sends. Only if the item isn't there: a game can arrive again, and the first wins. */
export function putBobs27Input(tableName: string, item: Bobs27Item): PutCommandInput {
  return {
    TableName: tableName,
    Item: item,
    ConditionExpression: 'attribute_not_exists(#gameId)',
    ExpressionAttributeNames: { '#gameId': 'gameId' },
  };
}

/**
 * The update DynamoDbBobs27Repository sends for the personal best, in an item of its own as Round the Board's is (its
 * D23), but only ever higher: so it's safe to repeat, and order doesn't matter.
 */
export function updateBestScoreInput(tableName: string, idpSubject: string, score: number): UpdateCommandInput {
  return {
    TableName: tableName,
    Key: { idpSubject, gameId: BEST_GAME_ID },
    UpdateExpression: 'SET #best = :score',
    ConditionExpression: 'attribute_not_exists(#best) OR #best < :score',
    ExpressionAttributeNames: { '#best': 'bestScore' },
    ExpressionAttributeValues: { ':score': score },
  };
}

/**
 * Keeps the finished game in its player's history, then their personal best, unless it was a bust: that's never a best
 * (D13). Safe to repeat: the best is checked even for a game already stored, so a retry after a failure between the two
 * writes still records it.
 */
export async function persistBobs27(message: Bobs27Message, completed: string, repository: Bobs27Repository): Promise<void> {
  const item = toBobs27Item(message, completed);
  const added = await repository.save(item);
  const detail = { gameId: item.gameId, subject: item.idpSubject, score: item.score };
  logger.info(
    added
      ? `Bob's 27 game ${item.gameId} added to the history of user ${item.idpSubject}`
      : `Bob's 27 game ${item.gameId} already in the history of user ${item.idpSubject}; skipping`,
    // Only when added, so a retried message isn't counted twice.
    { event: added ? 'bobs_27_completed' : undefined, ...detail },
  );
  if (!isBust(item.score) && (await repository.recordBest(item.idpSubject, item.score))) {
    logger.info(`Bob's 27 game ${item.gameId} is a personal best for user ${item.idpSubject}`, {
      event: 'bobs_27_personal_best',
      ...detail,
    });
  }
}
