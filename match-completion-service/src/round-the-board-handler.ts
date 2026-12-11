import type { SQSRecord } from 'aws-lambda';
import { logger, roundTheBoardHistoryTableName } from './config';
import { completedAt } from './match-history';
import { type RoundTheBoardRepository, RoundTheBoardMessageSchema, persistRoundTheBoard } from './round-the-board';
import { DynamoDbRoundTheBoardRepository } from './round-the-board-repository';
import { createSqsFifoHandler } from './sqs-fifo-handler';
import { createDocumentClient } from './user-repository';

/*
 * Entry point of the second Lambda, dartsy-round-the-board-completion (spec: round-the-board, D9), triggered by the
 * round-the-board-complete.fifo event source mapping. Built from this package alongside handler.ts, with its own role:
 * it can only write the Round the Board history.
 */

/**
 * Creates a handler over the given repository. Tests pass a fake; Lambda uses the DynamoDB one below. `now` is the
 * completion time of a message without a SentTimestamp.
 */
export function createRoundTheBoardHandler(
  repository: RoundTheBoardRepository,
  now: () => Date = () => new Date(),
) {
  return createSqsFifoHandler(async (record: SQSRecord) => {
    const message = RoundTheBoardMessageSchema.parse(JSON.parse(record.body));
    logger.info(`Received Round the Board complete message for gameId: ${message.gameId}`, {
      gameId: message.gameId,
      messageId: record.messageId,
    });
    await persistRoundTheBoard(message, completedAt(record.attributes.SentTimestamp, now), repository);
  });
}

// Created once per execution environment, so warm invocations reuse the client and its connections.
export const handler = createRoundTheBoardHandler(
  new DynamoDbRoundTheBoardRepository(createDocumentClient(), roundTheBoardHistoryTableName),
);
