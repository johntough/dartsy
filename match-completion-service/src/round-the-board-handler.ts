import type { SQSRecord } from 'aws-lambda';
import { type Bobs27Repository, Bobs27MessageSchema, isBobs27Message, persistBobs27 } from './bobs-27';
import { DynamoDbBobs27Repository } from './bobs-27-repository';
import {
  bobs27HistoryTableName,
  cricketHistoryTableName,
  finish121HistoryTableName,
  logger,
  roundTheBoardHistoryTableName,
} from './config';
import { type CricketRepository, CricketMessageSchema, isCricketMessage, persistCricket } from './cricket';
import { DynamoDbCricketRepository } from './cricket-repository';
import { type Finish121Repository, Finish121MessageSchema, isFinish121Message, persistFinish121 } from './finish-121';
import { DynamoDbFinish121Repository } from './finish-121-repository';
import { completedAt } from './match-history';
import { type RoundTheBoardRepository, RoundTheBoardMessageSchema, persistRoundTheBoard } from './round-the-board';
import { DynamoDbRoundTheBoardRepository } from './round-the-board-repository';
import { createSqsFifoHandler } from './sqs-fifo-handler';
import { createDocumentClient } from './user-repository';

/*
 * Entry point of the second Lambda, dartsy-round-the-board-completion (spec: round-the-board, D9), triggered by the
 * round-the-board-complete.fifo event source mapping. Built from this package alongside handler.ts, with its own role:
 * it can only write the practice games' histories. Bob's 27, 121 Finish and Cricket games come through the same queue and
 * function (specs: bobs-27, 121-finish, cricket), each kept in its own table: the names are from when Round the Board was the
 * only one.
 */

/** Each practice game's history. */
export interface PracticeRepositories {
  roundTheBoard: RoundTheBoardRepository;
  bobs27: Bobs27Repository;
  finish121: Finish121Repository;
  cricket: CricketRepository;
}

/**
 * Creates a handler over the given repositories. Tests pass fakes; Lambda uses the DynamoDB ones below. `now` is the
 * completion time of a message without a SentTimestamp.
 */
export function createPracticeHandler(
  repositories: PracticeRepositories,
  now: () => Date = () => new Date(),
) {
  return createSqsFifoHandler(async (record: SQSRecord) => {
    const body: unknown = JSON.parse(record.body);
    const completed = completedAt(record.attributes.SentTimestamp, now);
    if (isBobs27Message(body)) {
      const message = Bobs27MessageSchema.parse(body);
      logger.info(`Received Bob's 27 complete message for gameId: ${message.gameId}`, {
        gameId: message.gameId,
        messageId: record.messageId,
      });
      await persistBobs27(message, completed, repositories.bobs27);
      return;
    }
    if (isFinish121Message(body)) {
      const message = Finish121MessageSchema.parse(body);
      logger.info(`Received 121 Finish complete message for gameId: ${message.gameId}`, {
        gameId: message.gameId,
        messageId: record.messageId,
      });
      await persistFinish121(message, completed, repositories.finish121);
      return;
    }
    if (isCricketMessage(body)) {
      const message = CricketMessageSchema.parse(body);
      logger.info(`Received Cricket complete message for gameId: ${message.gameId}`, {
        gameId: message.gameId,
        messageId: record.messageId,
      });
      await persistCricket(message, completed, repositories.cricket);
      return;
    }
    const message = RoundTheBoardMessageSchema.parse(body);
    logger.info(`Received Round the Board complete message for gameId: ${message.gameId}`, {
      gameId: message.gameId,
      messageId: record.messageId,
    });
    await persistRoundTheBoard(message, completed, repositories.roundTheBoard);
  });
}

// Created once per execution environment, so warm invocations reuse the client and its connections.
const client = createDocumentClient();

export const handler = createPracticeHandler({
  roundTheBoard: new DynamoDbRoundTheBoardRepository(client, roundTheBoardHistoryTableName),
  bobs27: new DynamoDbBobs27Repository(client, bobs27HistoryTableName),
  finish121: new DynamoDbFinish121Repository(client, finish121HistoryTableName),
  cricket: new DynamoDbCricketRepository(client, cricketHistoryTableName),
});
