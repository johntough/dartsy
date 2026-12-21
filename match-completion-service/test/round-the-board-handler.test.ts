import { readFileSync } from 'node:fs';
import type { Context, SQSEvent, SQSRecord } from 'aws-lambda';
import { describe, expect, it, vi } from 'vitest';
import { logger } from '../src/config';
import type { RoundTheBoardRepository } from '../src/round-the-board';
import { createPracticeHandler } from '../src/round-the-board-handler';
import { FakeBobs27Repository } from './support/fake-bobs-27-repository';
import { FakeCricketRepository } from './support/fake-cricket-repository';
import { FakeFinish121Repository } from './support/fake-finish-121-repository';
import { FakeRoundTheBoardRepository } from './support/fake-round-the-board-repository';

/** What match-engine publishes for a finished game: 81 darts. */
const MESSAGE = readFileSync(new URL('./fixtures/round-the-board-message.json', import.meta.url), 'utf8');

/** An empty history for each practice game. */
const fakes = () => ({
  roundTheBoard: new FakeRoundTheBoardRepository(),
  bobs27: new FakeBobs27Repository(),
  finish121: new FakeFinish121Repository(),
  cricket: new FakeCricketRepository(),
});

/** The handler, for the tests of Round the Board alone. */
const createRoundTheBoardHandler = (roundTheBoard: RoundTheBoardRepository, now?: () => Date) =>
  createPracticeHandler({ ...fakes(), roundTheBoard }, now);

const NOW = new Date('2026-12-11T09:00:00.000Z');
const context = { awsRequestId: 'test-request', functionName: 'round-the-board-completion' } as Context;

/** When match-engine sent the test messages. */
const SENT = '2026-12-10T18:30:00.000Z';

function record(body: string, messageId: string, sent = String(Date.parse(SENT))): SQSRecord {
  return {
    messageId,
    receiptHandle: `receipt-${messageId}`,
    body,
    attributes: {
      ApproximateReceiveCount: '1',
      SentTimestamp: sent,
      SenderId: 'local',
      ApproximateFirstReceiveTimestamp: '0',
      MessageGroupId: 'player-sub',
      MessageDeduplicationId: messageId,
      SequenceNumber: '1',
    },
    messageAttributes: {},
    md5OfBody: '',
    eventSource: 'aws:sqs',
    eventSourceARN: 'arn:aws:sqs:eu-west-2:000000000000:round-the-board-complete.fifo',
    awsRegion: 'eu-west-2',
  };
}

function event(...bodies: string[]): SQSEvent {
  return { Records: bodies.map((body, index) => record(body, `message-${index + 1}`)) };
}

/** The message for another game, so it's stored as a separate item. */
function anotherGame(gameId: string): string {
  return JSON.stringify({ ...JSON.parse(MESSAGE), gameId });
}

function failedIds(response: { batchItemFailures: { itemIdentifier: string }[] }): string[] {
  return response.batchItemFailures.map((failure) => failure.itemIdentifier);
}

describe('Round the Board handler', () => {
  it('keeps the game in the history, dated when match-engine sent it', async () => {
    const repository = new FakeRoundTheBoardRepository();

    const response = await createRoundTheBoardHandler(repository, () => NOW)(event(MESSAGE), context);

    expect(failedIds(response)).toEqual([]);
    expect(repository.items).toEqual([
      {
        idpSubject: 'player-sub',
        gameId: '3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c',
        completedAt: SENT,
        totalDarts: 81,
        dartsPerDouble: JSON.parse(MESSAGE).dartsPerDouble,
        version: 1,
      },
    ]);
  });

  it('dates a message with no sent time now, by the real clock unless given one', async () => {
    const repository = new FakeRoundTheBoardRepository();
    vi.useFakeTimers({ now: new Date('2026-12-12T08:00:00.000Z') });
    const unsent = (body: string) => ({ Records: [record(body, 'message-1', '0')] });

    await createRoundTheBoardHandler(repository)(unsent(MESSAGE), context);
    await createRoundTheBoardHandler(repository, () => NOW)(
      unsent(anotherGame('5a1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e')),
      context,
    );
    vi.useRealTimers();

    expect(repository.items.map((item) => item.completedAt)).toEqual([
      '2026-12-12T08:00:00.000Z',
      '2026-12-11T09:00:00.000Z',
    ]);
  });

  it('a repeated game is a success, and is stored once', async () => {
    const repository = new FakeRoundTheBoardRepository();
    const handler = createRoundTheBoardHandler(repository, () => NOW);

    const response = await handler(event(MESSAGE, MESSAGE), context);

    expect(failedIds(response)).toEqual([]);
    expect(repository.items).toHaveLength(1);
  });

  it.each([
    ['malformed JSON', 'not json'],
    ['too few doubles', JSON.stringify({ ...JSON.parse(MESSAGE), dartsPerDouble: [1, 2, 3] })],
    ['too many darts at a double', JSON.stringify({ ...JSON.parse(MESSAGE), dartsPerDouble: Array(20).fill(101) })],
  ])('reports %s as a batch item failure without throwing, and stores nothing', async (_, body) => {
    const repository = new FakeRoundTheBoardRepository();

    const response = await createRoundTheBoardHandler(repository, () => NOW)(event(body), context);

    expect(failedIds(response)).toEqual(['message-1']);
    expect(repository.items).toEqual([]);
  });

  it('logs why a record failed, and reports it, so it is retried', async () => {
    const error = new Error('User is not authorized to perform: dynamodb:PutItem');
    const handler = createRoundTheBoardHandler(
      { save: vi.fn().mockRejectedValue(error), recordBest: vi.fn().mockResolvedValue(false) },
      () => NOW,
    );
    const logError = vi.spyOn(logger, 'error');

    const response = await handler(event(MESSAGE), context);

    expect(failedIds(response)).toEqual(['message-1']);
    expect(logError).toHaveBeenCalledWith(
      'Failed to process message message-1; it will be retried',
      expect.objectContaining({ messageId: 'message-1', receiveCount: '1', error }),
    );
    logError.mockRestore();
  });

  it('FIFO partial batch: after the first failure, that record and every later one are reported', async () => {
    const save = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue(true);
    const handler = createRoundTheBoardHandler({ save, recordBest: vi.fn().mockResolvedValue(false) }, () => NOW);

    const response = await handler(
      event(
        MESSAGE,
        anotherGame('5a1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e'),
        anotherGame('6b2d3e4f-5a6b-4c7d-9e8f-0a1b2c3d4e5f'),
      ),
      context,
    );

    expect(failedIds(response)).toEqual(['message-2', 'message-3']);
    expect(save).toHaveBeenCalledTimes(2);
  });
});

describe("Bob's 27 games, on the same queue", () => {
  const BOBS_27 = readFileSync(new URL('./fixtures/bobs-27-message.json', import.meta.url), 'utf8');

  it('keeps each game in its own history, whichever order they arrive in', async () => {
    const repositories = fakes();

    const response = await createPracticeHandler(repositories)(
      event(BOBS_27, MESSAGE, BOBS_27.replace('7c1d9e2f', '8c1d9e2f')),
      context,
    );

    expect(failedIds(response)).toEqual([]);
    expect(repositories.roundTheBoard.items.map((item) => item.gameId)).toEqual([JSON.parse(MESSAGE).gameId]);
    expect(repositories.bobs27.items).toMatchObject([
      { idpSubject: 'player-sub', completedAt: SENT, score: 113 },
      { gameId: expect.stringMatching(/^8c1d9e2f/) },
    ]);
  });

  it("reports one that isn't a finished game, and stores nothing", async () => {
    const repositories = fakes();
    const unfinished = JSON.stringify({ ...JSON.parse(BOBS_27), hitsPerDouble: [1, 2, 3] });

    const response = await createPracticeHandler(repositories)(event(unfinished), context);

    expect(failedIds(response)).toEqual(['message-1']);
    expect(repositories.bobs27.items).toEqual([]);
    expect(repositories.roundTheBoard.items).toEqual([]);
  });
});

describe('121 Finish games, on the same queue', () => {
  const FINISH_121 = readFileSync(new URL('./fixtures/finish-121-message.json', import.meta.url), 'utf8');
  const BOBS_27 = readFileSync(new URL('./fixtures/bobs-27-message.json', import.meta.url), 'utf8');

  it('keeps each of the three games in its own history', async () => {
    const repositories = fakes();

    const response = await createPracticeHandler(repositories)(event(FINISH_121, MESSAGE, BOBS_27), context);

    expect(failedIds(response)).toEqual([]);
    expect(repositories.finish121.items).toMatchObject([
      { idpSubject: 'player-sub', completedAt: SENT, highestCheckout: 125, attemptsToHighest: 10 },
    ]);
    expect(repositories.roundTheBoard.items.map((item) => item.gameId)).toEqual([JSON.parse(MESSAGE).gameId]);
    expect(repositories.bobs27.items.map((item) => item.gameId)).toEqual([JSON.parse(BOBS_27).gameId]);
  });

  it("reports one that isn't a possible game, and stores nothing", async () => {
    const repositories = fakes();
    const impossible = JSON.stringify({ ...JSON.parse(FINISH_121), attempts: [...Array(50).fill(6), 0] });

    const response = await createPracticeHandler(repositories)(event(impossible), context);

    expect(failedIds(response)).toEqual(['message-1']);
    expect(repositories.finish121.items).toEqual([]);
  });
});

describe('Cricket games, on the same queue', () => {
  const CRICKET = readFileSync(new URL('./fixtures/cricket-message.json', import.meta.url), 'utf8');
  const FINISH_121 = readFileSync(new URL('./fixtures/finish-121-message.json', import.meta.url), 'utf8');
  const BOBS_27 = readFileSync(new URL('./fixtures/bobs-27-message.json', import.meta.url), 'utf8');

  it('keeps each of the four games in its own history', async () => {
    const repositories = fakes();

    const response = await createPracticeHandler(repositories)(event(CRICKET, MESSAGE, BOBS_27, FINISH_121), context);

    expect(failedIds(response)).toEqual([]);
    expect(repositories.cricket.items).toMatchObject([
      { idpSubject: 'player-sub', completedAt: SENT, botLevel: 3, won: true, darts: 15, marks: 22, points: 20, botPoints: 17 },
    ]);
    expect(repositories.cricket.best.get('player-sub')).toBe(440);
    expect(repositories.roundTheBoard.items.map((item) => item.gameId)).toEqual([JSON.parse(MESSAGE).gameId]);
    expect(repositories.bobs27.items.map((item) => item.gameId)).toEqual([JSON.parse(BOBS_27).gameId]);
    expect(repositories.finish121.items.map((item) => item.gameId)).toEqual([JSON.parse(FINISH_121).gameId]);
  });

  it("reports one that isn't finished, and stores nothing", async () => {
    const repositories = fakes();
    const json = JSON.parse(CRICKET);
    const unfinished = JSON.stringify({ ...json, visits: json.visits.slice(0, -1) });

    const response = await createPracticeHandler(repositories)(event(unfinished), context);

    expect(failedIds(response)).toEqual(['message-1']);
    expect(repositories.cricket.items).toEqual([]);
    expect(repositories.roundTheBoard.items).toEqual([]);
  });
});
