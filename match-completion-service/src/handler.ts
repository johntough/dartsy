import type { SQSRecord } from 'aws-lambda';
import { logger, matchHistoryTableName, usersTableName } from './config';
import { type UserRepository, persistMatchStats } from './match-completion';
import { type MatchHistoryRepository, completedAt, persistMatchHistory } from './match-history';
import { DynamoDbMatchHistoryRepository } from './match-history-repository';
import { MatchStateSchema } from './match-state';
import { createSqsFifoHandler } from './sqs-fifo-handler';
import { DynamoDbUserRepository, createDocumentClient } from './user-repository';

/*
 * Lambda entry point, triggered by the match-completion-queue.fifo event source mapping. The batch handling (FIFO
 * partial failures, logging a failed record) is in sqs-fifo-handler.ts.
 */

/**
 * Creates a handler over the given repositories. Tests pass fakes; Lambda uses the DynamoDB ones below. `now` is the
 * completion time of a message without a SentTimestamp.
 */
export function createHandler(
  userRepository: UserRepository,
  matchHistoryRepository: MatchHistoryRepository,
  now: () => Date = () => new Date(),
) {
  return createSqsFifoHandler(async (record: SQSRecord) => {
    const matchState = MatchStateSchema.parse(JSON.parse(record.body));
    logger.info(`Received match complete message for matchId: ${matchState.matchId}`, {
      matchId: matchState.matchId,
      messageId: record.messageId,
    });
    // Two independent steps, each safe to repeat: a retry after one of them failed redoes only what's missing. The
    // history goes first, so a match that fails it isn't yet in the stats either.
    await persistMatchHistory(matchState, completedAt(record.attributes.SentTimestamp, now), matchHistoryRepository);
    await persistMatchStats(matchState, userRepository);
  });
}

// Created once per execution environment, so warm invocations reuse the client and its connections.
const documentClient = createDocumentClient();
export const handler = createHandler(
  new DynamoDbUserRepository(documentClient, usersTableName),
  new DynamoDbMatchHistoryRepository(documentClient, matchHistoryTableName),
);
