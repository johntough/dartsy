import { randomUUID } from 'node:crypto';
import { SQSClient, SendMessageBatchCommand } from '@aws-sdk/client-sqs';
import { logger } from './config';
import { NO_NOTIFIER, type RegistrationEmail, type RegistrationNotifier, emailsFor } from './registration-emails';
import type { StoredTournament } from './tournament-bracket';

/** The most messages SQS takes at once. */
export const BATCH_SIZE = 10;
/** How long queueing may take before it's given up: the player is waiting on the request (D27). */
const TIMEOUT_MS = 1000;

/** Where emails are queued, or nowhere, where there's no queue: the local stack sends none. */
export function notifierOf({ tournamentEmailsQueueUrl }: { tournamentEmailsQueueUrl: string | null }): RegistrationNotifier {
  if (tournamentEmailsQueueUrl === null) return NO_NOTIFIER;
  const sqs = new SQSClient({ maxAttempts: 2, requestHandler: { connectionTimeout: TIMEOUT_MS, requestTimeout: TIMEOUT_MS, throwOnRequestTimeout: true } });
  return new SqsRegistrationNotifier(sqs, tournamentEmailsQueueUrl);
}

/**
 * Puts an email to each player a change affects on the queue (spec: tournament-registration, D27). FIFO, in a group for each
 * player, so that theirs arrive in order.
 */
export class SqsRegistrationNotifier implements RegistrationNotifier {
  constructor(
    private readonly sqs: Pick<SQSClient, 'send'>,
    private readonly queueUrl: string,
  ) {}

  async changed(before: StoredTournament, after: StoredTournament, actor: string): Promise<void> {
    const emails = emailsFor(before, after, actor);
    const batches = Array.from({ length: Math.ceil(emails.length / BATCH_SIZE) }, (_, i) => emails.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE));
    await Promise.all(batches.map((batch) => this.queue(after.tournamentId, batch)));
  }

  private async queue(tournamentId: string, emails: RegistrationEmail[]): Promise<void> {
    try {
      const { Failed = [] } = await this.sqs.send(
        new SendMessageBatchCommand({
          QueueUrl: this.queueUrl,
          Entries: emails.map((email, i) => ({
            Id: String(i),
            MessageBody: JSON.stringify(email),
            MessageGroupId: email.subject,
            // Each is queued once: this is only for the client's own retry.
            MessageDeduplicationId: randomUUID(),
          })),
        }),
      );
      if (Failed.length > 0) throw new Error(`SQS refused ${Failed.length}: ${Failed[0]!.Code}`);
    } catch (error) {
      logger.error(`Couldn't queue ${emails.length} emails for tournament ${tournamentId}`, { tournamentId, error });
    }
  }
}
