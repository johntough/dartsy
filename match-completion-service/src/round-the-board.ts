import type { PutCommandInput, UpdateCommandInput } from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { logger } from './config';

/*
 * Round the Board (spec: round-the-board): a player throws at double 1 until they hit it, then double 2, and so on to
 * double 20. match-engine publishes each finished game to the round-the-board-complete queue
 * (match-engine/src/round-the-board.ts); this keeps it in the player's Round the Board history.
 */

/** Doubles 1 to 20, in order. */
export const DOUBLES = 20;

/** A sanity cap on the darts at one double (D7): no real attempt needs more, so a bigger count is a bad message. */
export const MAX_DARTS_PER_DOUBLE = 100;

/**
 * The message match-engine publishes. Strict, unlike the match message: there are no older producers to be lenient
 * with, and a message this can't read is retried and then dead-lettered rather than stored wrongly.
 */
export const RoundTheBoardMessageSchema = z.object({
  idpSubject: z.string().min(1),
  gameId: z.uuid(),
  /** Darts thrown at each double, double 1 first. Each count includes the dart that hit, so it's at least 1. */
  dartsPerDouble: z.array(z.number().int().min(1).max(MAX_DARTS_PER_DOUBLE)).length(DOUBLES),
});

export type RoundTheBoardMessage = z.infer<typeof RoundTheBoardMessageSchema>;

/** One finished game in the round-the-board-history table, keyed by idpSubject and gameId. */
export interface RoundTheBoardItem {
  idpSubject: string;
  gameId: string;
  /** ISO-8601, UTC: the sort key of the table's byCompletedAt index. */
  completedAt: string;
  totalDarts: number;
  dartsPerDouble: number[];
  version: typeof ITEM_VERSION;
}

const ITEM_VERSION = 1;

/**
 * The sort key of each player's personal best item in the same table: `{ idpSubject, gameId: '#best', bestTotalDarts }`,
 * the fewest darts they've taken to finish (spec: round-the-board, D23). A game's ID is a UUID, so it's never this. It
 * has no completedAt, so the byCompletedAt index, and with it the history list, leaves it out. match-engine reads it by
 * the same key (match-engine/src/round-the-board-history.ts; its tests check the two agree).
 */
export const BEST_GAME_ID = '#best';

/** The Round the Board history table, write only. */
export interface RoundTheBoardRepository {
  /** Stores the item unless the user already has this game. Returns false, changing nothing, if they had. */
  save(item: RoundTheBoardItem): Promise<boolean>;
  /** Makes `totalDarts` the user's personal best if it's fewer than their best so far. Returns whether it was. */
  recordBest(idpSubject: string, totalDarts: number): Promise<boolean>;
}

export function toRoundTheBoardItem(message: RoundTheBoardMessage, completed: string): RoundTheBoardItem {
  return {
    idpSubject: message.idpSubject,
    gameId: message.gameId,
    completedAt: completed,
    totalDarts: message.dartsPerDouble.reduce((total, darts) => total + darts, 0),
    dartsPerDouble: message.dartsPerDouble,
    version: ITEM_VERSION,
  };
}

/**
 * The put DynamoDbRoundTheBoardRepository sends. Only if the item isn't there: the same game can arrive again (an SQS
 * retry, or the UI sending it again after the queue's 5-minute deduplication), and the first write wins.
 */
export function putRoundTheBoardInput(tableName: string, item: RoundTheBoardItem): PutCommandInput {
  return {
    TableName: tableName,
    Item: item,
    ConditionExpression: 'attribute_not_exists(#gameId)',
    ExpressionAttributeNames: { '#gameId': 'gameId' },
  };
}

/**
 * The update DynamoDbRoundTheBoardRepository sends for the personal best: only ever lower, so it's safe to repeat and
 * order doesn't matter. A game that isn't a new best fails the condition and changes nothing.
 */
export function updateBestInput(tableName: string, idpSubject: string, totalDarts: number): UpdateCommandInput {
  return {
    TableName: tableName,
    Key: { idpSubject, gameId: BEST_GAME_ID },
    UpdateExpression: 'SET #best = :darts',
    ConditionExpression: 'attribute_not_exists(#best) OR #best > :darts',
    ExpressionAttributeNames: { '#best': 'bestTotalDarts' },
    ExpressionAttributeValues: { ':darts': totalDarts },
  };
}

/**
 * Keeps the finished game in its player's history, then their personal best. Safe to repeat: the best is checked even
 * for a game already stored, so a retry after a failure between the two writes still records it.
 */
export async function persistRoundTheBoard(
  message: RoundTheBoardMessage,
  completed: string,
  repository: RoundTheBoardRepository,
): Promise<void> {
  const item = toRoundTheBoardItem(message, completed);
  const added = await repository.save(item);
  logger.info(
    added
      ? `Round the Board game ${item.gameId} added to the history of user ${item.idpSubject}`
      : `Round the Board game ${item.gameId} already in the history of user ${item.idpSubject}; skipping`,
    {
      // Only when added, so a retried message isn't counted twice.
      event: added ? 'round_the_board_completed' : undefined,
      gameId: item.gameId,
      subject: item.idpSubject,
      totalDarts: item.totalDarts,
    },
  );
  if (await repository.recordBest(item.idpSubject, item.totalDarts)) {
    logger.info(`Round the Board game ${item.gameId} is a personal best for user ${item.idpSubject}`, {
      event: 'round_the_board_personal_best',
      gameId: item.gameId,
      subject: item.idpSubject,
      totalDarts: item.totalDarts,
    });
  }
}
