import { SqsFifoPartialProcessorAsync, processPartialResponse } from '@aws-lambda-powertools/batch';
import type { Context, SQSBatchResponse, SQSEvent, SQSRecord } from 'aws-lambda';
import { logger, matchHistoryTableName, usersTableName } from './config';
import { type UserRepository, persistMatchStats } from './match-completion';
import { type MatchHistoryRepository, completedAt, persistMatchHistory } from './match-history';
import { DynamoDbMatchHistoryRepository } from './match-history-repository';
import { MatchStateSchema } from './match-state';
import { DynamoDbUserRepository, createDocumentClient } from './user-repository';

/*
 * Lambda entry point, triggered by the match-completion-queue.fifo event source mapping with
 * ReportBatchItemFailures enabled.
 *
 * FIFO partial batch: on the first failed record, that record and every later one are reported as failed, so they
 * stay on the queue in order and nothing after a failure is applied early. A failed record is retried after the
 * queue's visibility timeout and dead-lettered after maxReceiveCount.
 *
 * The async processor is required: the record handler awaits DynamoDB, and the sync processor wouldn't await it,
 * so a failed record would count as a success and be deleted. throwOnFullBatchFailure: false returns failures as
 * batchItemFailures even when every record fails, instead of throwing; the effect on the queue is the same.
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
  const processor = new SqsFifoPartialProcessorAsync();

  async function recordHandler(record: SQSRecord): Promise<void> {
    try {
      const matchState = MatchStateSchema.parse(JSON.parse(record.body));
      logger.info(`Received match complete message for matchId: ${matchState.matchId}`, {
        matchId: matchState.matchId,
        messageId: record.messageId,
      });
      // Two independent steps, each safe to repeat: a retry after one of them failed redoes only what's missing. The
      // history goes first, so a match that fails it isn't yet in the stats either.
      await persistMatchHistory(matchState, completedAt(record.attributes.SentTimestamp, now), matchHistoryRepository);
      await persistMatchStats(matchState, userRepository);
    } catch (error) {
      // The batch processor reports the record as failed but doesn't log why; without this, a failing message is
      // retried and dead-lettered with no trace of the error.
      logger.error(`Failed to process message ${record.messageId}; it will be retried`, {
        messageId: record.messageId,
        receiveCount: record.attributes.ApproximateReceiveCount,
        error,
      });
      throw error;
    }
  }

  return async (event: SQSEvent, context: Context): Promise<SQSBatchResponse> => {
    logger.addContext(context);
    return processPartialResponse(event, recordHandler, processor, {
      context,
      throwOnFullBatchFailure: false,
    });
  };
}

// Created once per execution environment, so warm invocations reuse the client and its connections.
const documentClient = createDocumentClient();
export const handler = createHandler(
  new DynamoDbUserRepository(documentClient, usersTableName),
  new DynamoDbMatchHistoryRepository(documentClient, matchHistoryTableName),
);
