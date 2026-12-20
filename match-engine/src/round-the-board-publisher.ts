import { SendMessageCommand, type SQSClient } from '@aws-sdk/client-sqs';
import { logger } from './config';
import type { Bobs27Message, Bobs27Publisher } from './bobs-27';
import type { RoundTheBoardMessage, RoundTheBoardPublisher } from './round-the-board';

/**
 * Publishes finished practice games to the round-the-board-complete SQS FIFO queue: Round the Board's (spec:
 * round-the-board, D8) and Bob's 27's, which share it (spec: bobs-27, D9).
 */
export class SqsRoundTheBoardPublisher implements RoundTheBoardPublisher, Bobs27Publisher {
  constructor(
    private readonly sqs: Pick<SQSClient, 'send'>,
    private readonly queueUrl: string,
  ) {}

  async publishRoundTheBoardComplete(message: RoundTheBoardMessage): Promise<void> {
    await this.publish('Round the Board', message);
  }

  async publishBobs27Complete(message: Bobs27Message): Promise<void> {
    await this.publish("Bob's 27", message);
  }

  /**
   * One message group per player: each game is a single conditional put, with nothing to read and modify, so
   * different players' games needn't wait for each other. A repeat of the same game within SQS's 5-minute
   * deduplication window is dropped; a later one is ignored by match-completion-service's conditional put.
   *
   * Logs and rethrows a failure: the request then fails (500), and the UI keeps the game and sends it again.
   */
  private async publish(game: string, message: RoundTheBoardMessage | Bobs27Message): Promise<void> {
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
      logger.info(`${game} complete message sent for gameId: ${gameId}`, { gameId });
    } catch (error) {
      logger.error(`Failed to send ${game} complete message for gameId ${gameId}`, {
        gameId,
        error,
      });
      throw error;
    }
  }
}
