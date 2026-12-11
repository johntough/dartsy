import { SqsFifoPartialProcessorAsync, processPartialResponse } from '@aws-lambda-powertools/batch';
import type { Context, SQSBatchResponse, SQSEvent, SQSRecord } from 'aws-lambda';
import { logger } from './config';

/*
 * The SQS side of both Lambdas (handler.ts and round-the-board-handler.ts), each triggered by its own FIFO queue's
 * event source mapping with ReportBatchItemFailures enabled.
 *
 * FIFO partial batch: on the first failed record, that record and every later one are reported as failed, so they
 * stay on the queue in order and nothing after a failure is applied early. A failed record is retried after the
 * queue's visibility timeout and dead-lettered after maxReceiveCount.
 *
 * The async processor is required: the record handler awaits DynamoDB, and the sync processor wouldn't await it,
 * so a failed record would count as a success and be deleted. throwOnFullBatchFailure: false returns failures as
 * batchItemFailures even when every record fails, instead of throwing; the effect on the queue is the same.
 */
export function createSqsFifoHandler(recordHandler: (record: SQSRecord) => Promise<void>) {
  const processor = new SqsFifoPartialProcessorAsync();

  async function handleRecord(record: SQSRecord): Promise<void> {
    try {
      await recordHandler(record);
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
    return processPartialResponse(event, handleRecord, processor, {
      context,
      throwOnFullBatchFailure: false,
    });
  };
}
