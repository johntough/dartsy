import { SendMessageCommand, type SQSClient } from '@aws-sdk/client-sqs';
import { logger } from './config';
import type { RoundTheBoardMessage, RoundTheBoardPublisher } from './round-the-board';

/** Publishes finished Round the Board games to the round-the-board-complete SQS FIFO queue (spec: round-the-board, D8). */
export class SqsRoundTheBoardPublisher implements RoundTheBoardPublisher {
  constructor(
    private readonly sqs: Pick<SQSClient, 'send'>,
    private readonly queueUrl: string,
  ) {}

  /**
   * One message group per player: each game is a single conditional put, with nothing to read and modify, so
   * different players' games needn't wait for each other. A repeat of the same game within SQS's 5-minute
   * deduplication window is dropped; a later one is ignored by match-completion-service's conditional put.
   *
   * Logs and rethrows a failure: the request then fails (500), and the UI keeps the game and sends it again.
   */
  async publishRoundTheBoardComplete(message: RoundTheBoardMessage): Promise<void> {
    const { gameId } = message;
    try {
      await this.sqs.send(
        new SendMessageCommand({
          QueueUrl: this.queueUrl,
          MessageBody: JSON.stringify(message),
          MessageGroupId: message.idpSubject,
          MessageDeduplicationId: gameId,
        }),
      );
      logger.info(`Round the Board complete message sent to ${this.queueUrl} for gameId: ${gameId}`, { gameId });
    } catch (error) {
      logger.error(`Failed to send Round the Board complete message to ${this.queueUrl} for gameId ${gameId}`, {
        gameId,
        error,
      });
      throw error;
    }
  }
}
