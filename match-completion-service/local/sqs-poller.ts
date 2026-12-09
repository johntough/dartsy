/*
 * Local stand-in for Lambda's SQS event source mapping. Never part of the Lambda image.
 *
 * Long-polls the queue, sends each batch to the function's Runtime Interface Emulator (RIE) as an SQSEvent, and
 * deletes the messages that succeeded (see batch-outcome.ts). Messages it doesn't delete become visible again after
 * the queue's visibility timeout, and the queue moves them to its DLQ after maxReceiveCount, as in AWS.
 *
 * Batches are processed one at a time, which is also what a FIFO queue with a single message group gets in AWS.
 */
import {
  DeleteMessageBatchCommand,
  GetQueueUrlCommand,
  type Message,
  ReceiveMessageCommand,
  SQSClient,
} from '@aws-sdk/client-sqs';
import type { SQSEvent, SQSRecord } from 'aws-lambda';
import { type InvokeResult, decideBatchOutcome } from './batch-outcome';

const queueName = requiredEnv('QUEUE_NAME');
const functionUrl = requiredEnv('FUNCTION_URL');
const batchSize = Number(process.env.BATCH_SIZE ?? '10');
const region = process.env.AWS_REGION ?? 'eu-west-2';

// Endpoint from AWS_ENDPOINT_URL_SQS (ElasticMQ locally).
const sqs = new SQSClient({});

process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));

await main();

async function main(): Promise<void> {
  const queueUrl = await retryUntilReady('queue', async () => {
    const { QueueUrl } = await sqs.send(new GetQueueUrlCommand({ QueueName: queueName }));
    return QueueUrl!;
  });
  await retryUntilReady('function', waitForFunction);
  log('info', `Polling ${queueName} in batches of up to ${batchSize}; invoking ${functionUrl}`);

  for (;;) {
    try {
      await pollOnce(queueUrl);
    } catch (error) {
      log('error', `Poll failed: ${describe(error)}`);
      await sleep(5_000);
    }
  }
}

async function pollOnce(queueUrl: string): Promise<void> {
  const { Messages = [] } = await sqs.send(
    new ReceiveMessageCommand({
      QueueUrl: queueUrl,
      MaxNumberOfMessages: batchSize,
      WaitTimeSeconds: 20,
      MessageSystemAttributeNames: ['All'],
      MessageAttributeNames: ['All'],
    }),
  );
  if (Messages.length === 0) {
    return;
  }

  const records = Messages.map((message) => toRecord(message, queueUrl));
  const messageIds = records.map((record) => record.messageId);

  let result: InvokeResult;
  try {
    const response = await fetch(functionUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ Records: records } satisfies SQSEvent),
    });
    result = { status: response.status, body: await response.text() };
  } catch (error) {
    // Couldn't reach the function: like a failed invoke in AWS, the messages come back after the visibility timeout.
    log('error', `Invoke failed for ${messageIds.join(', ')}: ${describe(error)}; leaving them on the queue`);
    return;
  }

  const outcome = decideBatchOutcome(messageIds, result);
  if (outcome.deleteIds.length > 0) {
    await deleteMessages(queueUrl, records, outcome.deleteIds);
  }

  switch (outcome.kind) {
    case 'success':
      log('info', `Batch of ${messageIds.length} succeeded; deleted ${messageIds.join(', ')}`);
      break;
    case 'partial-failure':
      log(
        'warn',
        `Batch of ${messageIds.length}: deleted [${outcome.deleteIds.join(', ')}], ` +
          `left for retry [${outcome.failedIds.join(', ')}]`,
      );
      break;
    case 'function-error':
      log('warn', `Batch of ${messageIds.length} failed (${outcome.reason}); left for retry [${messageIds.join(', ')}]`);
      break;
  }
}

async function deleteMessages(queueUrl: string, records: SQSRecord[], deleteIds: string[]): Promise<void> {
  const toDelete = new Set(deleteIds);
  const { Failed = [] } = await sqs.send(
    new DeleteMessageBatchCommand({
      QueueUrl: queueUrl,
      Entries: records
        .filter((record) => toDelete.has(record.messageId))
        .map((record, index) => ({ Id: String(index), ReceiptHandle: record.receiptHandle })),
    }),
  );
  if (Failed.length > 0) {
    log('error', `Failed to delete ${Failed.length} message(s): ${JSON.stringify(Failed)}`);
  }
}

/** Shaped like the records Lambda's event source mapping sends. */
function toRecord(message: Message, queueUrl: string): SQSRecord {
  const attributes = message.Attributes ?? {};
  return {
    messageId: message.MessageId!,
    receiptHandle: message.ReceiptHandle!,
    body: message.Body ?? '',
    attributes: {
      ApproximateReceiveCount: attributes.ApproximateReceiveCount ?? '1',
      SentTimestamp: attributes.SentTimestamp ?? '0',
      SenderId: attributes.SenderId ?? 'local',
      ApproximateFirstReceiveTimestamp: attributes.ApproximateFirstReceiveTimestamp ?? '0',
      ...(attributes.MessageGroupId && { MessageGroupId: attributes.MessageGroupId }),
      ...(attributes.MessageDeduplicationId && { MessageDeduplicationId: attributes.MessageDeduplicationId }),
      ...(attributes.SequenceNumber && { SequenceNumber: attributes.SequenceNumber }),
    },
    messageAttributes: {},
    md5OfBody: message.MD5OfBody ?? '',
    eventSource: 'aws:sqs',
    eventSourceARN: `arn:aws:sqs:${region}:000000000000:${queueUrl.split('/').pop()}`,
    awsRegion: region,
  };
}

/** The RIE answers any HTTP request once it's listening; a connection error means it isn't up yet. */
async function waitForFunction(): Promise<void> {
  await fetch(new URL('/', functionUrl), { method: 'GET' });
}

async function retryUntilReady<T>(what: string, attempt: () => Promise<T>): Promise<T> {
  for (let delay = 500; ; delay = Math.min(delay * 2, 10_000)) {
    try {
      return await attempt();
    } catch (error) {
      log('info', `Waiting for ${what}: ${describe(error)}`);
      await sleep(delay);
    }
  }
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} must be set`);
  }
  return value;
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    const cause = error.cause instanceof Error ? ` (${error.cause.message})` : '';
    return `${error.name}: ${error.message}${cause}`;
  }
  return String(error);
}

function log(level: 'info' | 'warn' | 'error', message: string): void {
  console.log(JSON.stringify({ level, time: new Date().toISOString(), service: 'match-completion-trigger', message }));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
