import { SendMessageCommand, type SQSClient } from '@aws-sdk/client-sqs';
import { logger } from './config';
import type { Bobs27Message, Bobs27Publisher } from './bobs-27';
import type { CricketMessage, CricketPublisher } from './cricket';
import type { Finish121Message, Finish121Publisher } from './finish-121';
import type { RoundTheBoardMessage, RoundTheBoardPublisher } from './round-the-board';

/** A finished practice game, of any kind. */
type PracticeMessage = RoundTheBoardMessage | Bobs27Message | Finish121Message | CricketMessage;

/**
 * Publishes finished practice games to the round-the-board-complete SQS FIFO queue: Round the Board's (spec:
 * round-the-board, D8), and Bob's 27's, 121 Finish's and Cricket's, which share it (specs: bobs-27, 121-finish, D9 in
 * each, and cricket, D18).
 */
export class SqsRoundTheBoardPublisher implements
  RoundTheBoardPublisher,
  Bobs27Publisher,
  Finish121Publisher,
  CricketPublisher
{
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

  async publishFinish121Complete(message: Finish121Message): Promise<void> {
    await this.publish('121 Finish', message);
  }

  async publishCricketComplete(message: CricketMessage): Promise<void> {
    await this.publish('Cricket', message);
  }

  /**
   * One message group per player: each game is a single conditional put, with nothing to read and modify, so
   * different players' games needn't wait for each other. A repeat of the same game within SQS's 5-minute
   * deduplication window is dropped; a later one is ignored by match-completion-service's conditional put.
   *
   * Logs and rethrows a failure: the request then fails (500), and the UI keeps the game and sends it again.
   */
  private async publish(game: string, message: PracticeMessage): Promise<void> {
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
