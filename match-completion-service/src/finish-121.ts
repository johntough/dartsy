import type { PutCommandInput, UpdateCommandInput } from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { logger } from './config';
import { BEST_GAME_ID } from './round-the-board';

/*
 * 121 Finish (spec: 121-finish): up to nine darts to check out a target, from 121. A checkout moves it up 1, a miss down
 * 1 but never below the base, which is the last target checked out with three darts or that was a multiple of 5. It ends
 * when 170 is checked out, or when the player finishes. match-engine publishes each finished game to the
 * round-the-board-complete queue, beside the other practice games' (match-engine/src/finish-121.ts); this works out its
 * highest checkout and keeps it in the player's 121 Finish history.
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

/** A highest checkout, and the attempts it took: every one up to and including the first that checked it out. */
export interface Checkout {
  checkout: number;
  attempts: number;
}

/**
 * The highest checkout of a game with these attempts, null if it has none. `possible` is false if no game can go that
 * way: a three-dart checkout of a target that has none, or an attempt after 170 was checked out.
 */
export function readGame(attempts: number[]): { possible: boolean; highest: Checkout | null } {
  let target = START_TARGET;
  let base = START_TARGET;
  let highest: Checkout | null = null;
  for (const [index, result] of attempts.entries()) {
    if (target > LAST_TARGET || (result === 3 && NO_THREE_DART_CHECKOUT.includes(target))) {
      return { possible: false, highest: null };
    }
    if (result === MISSED) {
      target = Math.max(base, target - 1);
      continue;
    }
    if (highest === null || target > highest.checkout) highest = { checkout: target, attempts: index + 1 };
    if (result === 3 || target % 5 === 0) base = target;
    target += 1;
  }
  return { possible: true, highest };
}

/** What marks a 121 Finish message on the queue it shares (D9). */
export const FINISH_121_GAME = 'finish121';

export function isFinish121Message(body: unknown): boolean {
  return z.object({ game: z.literal(FINISH_121_GAME) }).safeParse(body).success;
}

/** The message match-engine publishes. One this can't read is retried and then dead-lettered, not stored wrongly. */
export const Finish121MessageSchema = z.object({
  game: z.literal(FINISH_121_GAME),
  idpSubject: z.string().min(1),
  gameId: z.uuid(),
  /** Each attempt, in order: 0 for a miss, or the darts it was checked out within. */
  attempts: z
    .array(z.literal([MISSED, 3, 6, 9]))
    .min(1)
    .max(MAX_ATTEMPTS)
    .refine((attempts) => readGame(attempts).possible, 'must be a possible game'),
});

export type Finish121Message = z.infer<typeof Finish121MessageSchema>;

/** One finished game in the finish-121-history table, keyed by idpSubject and gameId. */
export interface Finish121Item {
  idpSubject: string;
  gameId: string;
  /** ISO-8601, UTC: the sort key of the table's byCompletedAt index. */
  completedAt: string;
  /** Null, as attemptsToHighest is, if nothing was checked out. */
  highestCheckout: number | null;
  attemptsToHighest: number | null;
  attempts: number[];
  version: typeof ITEM_VERSION;
}

const ITEM_VERSION = 1;

/** The 121 Finish history table, write only. */
export interface Finish121Repository {
  /** Stores the item unless the user already has this game. Returns false, changing nothing, if they had. */
  save(item: Finish121Item): Promise<boolean>;
  /** Makes `highest` the user's personal best if it beats their best so far (D12). Returns whether it did. */
  recordBest(idpSubject: string, highest: Checkout): Promise<boolean>;
}

export function toFinish121Item(message: Finish121Message, completed: string): Finish121Item {
  const { highest } = readGame(message.attempts);
  return {
    idpSubject: message.idpSubject,
    gameId: message.gameId,
    completedAt: completed,
    highestCheckout: highest?.checkout ?? null,
    attemptsToHighest: highest?.attempts ?? null,
    attempts: message.attempts,
    version: ITEM_VERSION,
  };
}

/** The put DynamoDbFinish121Repository sends. Only if the item isn't there: a game can arrive again, and the first wins. */
export function putFinish121Input(tableName: string, item: Finish121Item): PutCommandInput {
  return {
    TableName: tableName,
    Item: item,
    ConditionExpression: 'attribute_not_exists(#gameId)',
    ExpressionAttributeNames: { '#gameId': 'gameId' },
  };
}

/**
 * The update DynamoDbFinish121Repository sends for the personal best, in an item of its own as Round the Board's is (its
 * D23): a higher checkout, or the same in fewer attempts. It only ever improves, so it's safe to repeat, in any order.
 */
export function updateBestCheckoutInput(tableName: string, idpSubject: string, highest: Checkout): UpdateCommandInput {
  return {
    TableName: tableName,
    Key: { idpSubject, gameId: BEST_GAME_ID },
    UpdateExpression: 'SET #checkout = :checkout, #attempts = :attempts',
    ConditionExpression:
      'attribute_not_exists(#checkout) OR #checkout < :checkout OR (#checkout = :checkout AND #attempts > :attempts)',
    ExpressionAttributeNames: { '#checkout': 'bestCheckout', '#attempts': 'bestAttempts' },
    ExpressionAttributeValues: { ':checkout': highest.checkout, ':attempts': highest.attempts },
  };
}

/**
 * Keeps the finished game in its player's history, then their personal best, if it has a checkout. Safe to repeat: the
 * best is checked even for a game already stored, so a retry after a failure between the two writes still records it.
 */
export async function persistFinish121(
  message: Finish121Message,
  completed: string,
  repository: Finish121Repository,
): Promise<void> {
  const item = toFinish121Item(message, completed);
  const added = await repository.save(item);
  const detail = { gameId: item.gameId, subject: item.idpSubject, highestCheckout: item.highestCheckout };
  logger.info(
    added
      ? `121 Finish game ${item.gameId} added to the history of user ${item.idpSubject}`
      : `121 Finish game ${item.gameId} already in the history of user ${item.idpSubject}; skipping`,
    // Only when added, so a retried message isn't counted twice.
    { event: added ? 'finish_121_completed' : undefined, ...detail },
  );
  const { highest } = readGame(message.attempts);
  if (highest !== null && (await repository.recordBest(item.idpSubject, highest))) {
    logger.info(`121 Finish game ${item.gameId} is a personal best for user ${item.idpSubject}`, {
      event: 'finish_121_personal_best',
      ...detail,
    });
  }
}
