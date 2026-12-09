import { SendMessageCommand, type SQSClient } from '@aws-sdk/client-sqs';
import { logger } from './config';
import type { MatchCompletionPublisher } from './match-service';
import type { MatchState } from './match-state';

/**
 * Every message shares one group, so match-completion-service processes them strictly one at a time: persisting stats
 * is a read-modify-write on the user item, so two matches for the same user in parallel could lose an update.
 */
export const MESSAGE_GROUP_ID = 'match-completion';

/** Publishes completed matches to the match-completion SQS FIFO queue (D9). */
export class SqsMatchCompletionPublisher implements MatchCompletionPublisher {
  constructor(
    private readonly sqs: Pick<SQSClient, 'send'>,
    private readonly queueUrl: string,
  ) {}

  /**
   * The body is the MatchState JSON that match-completion's schema reads. A repeat publish of the same match within
   * SQS's 5-minute deduplication window is dropped.
   *
   * Logs and rethrows a failure. The match is already saved, but the score update then fails (500), so the UI sends
   * it again and match-service publishes the saved match again (see MatchService.updateState).
   */
  async publishMatchComplete(matchState: MatchState): Promise<void> {
    const matchId = matchState.matchId;
    try {
      await this.sqs.send(
        new SendMessageCommand({
          QueueUrl: this.queueUrl,
          MessageBody: JSON.stringify(matchState),
          MessageGroupId: MESSAGE_GROUP_ID,
          MessageDeduplicationId: matchId ?? undefined,
        }),
      );
      logger.info(`Match complete message sent to ${this.queueUrl} for matchId: ${matchId}`, { matchId });
    } catch (error) {
      logger.error(`Failed to send match complete message to ${this.queueUrl} for matchId ${matchId}`, {
        matchId,
        error,
      });
      throw error;
    }
  }
}
