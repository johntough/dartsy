import { readFileSync } from 'node:fs';
import type { Context, SQSEvent, SQSRecord } from 'aws-lambda';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { logger } from '../src/config';
import { createHandler } from '../src/handler';
import { type UserRepository, persistMatchStats } from '../src/match-completion';
import { type MatchHistoryRepository, persistMatchHistory } from '../src/match-history';
import type { MatchState } from '../src/match-state';

vi.mock('../src/match-completion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/match-completion')>()),
  persistMatchStats: vi.fn(),
}));

vi.mock('../src/match-history', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/match-history')>()),
  persistMatchHistory: vi.fn(),
}));

const persist = vi.mocked(persistMatchStats);
const keep = vi.mocked(persistMatchHistory);

/** Shaped like the JSON match-engine publishes, including fields this function ignores ("location", "scores"). */
const PRODUCER_MESSAGE = readFileSync(new URL('./fixtures/producer-message.json', import.meta.url), 'utf8');

// Both persist functions are mocked, so neither repository is ever used.
const repository = {} as UserRepository;
const historyRepository = {} as MatchHistoryRepository;
const NOW = new Date('2026-12-11T09:00:00.000Z');
const handler = createHandler(repository, historyRepository, () => NOW);
const context = { awsRequestId: 'test-request', functionName: 'match-completion' } as Context;

/** When match-engine sent the test messages: 2026-12-10T18:30:00.000Z. */
const SENT = String(Date.parse('2026-12-10T18:30:00.000Z'));

function record(body: string, messageId: string): SQSRecord {
  return {
    messageId,
    receiptHandle: `receipt-${messageId}`,
    body,
    attributes: {
      ApproximateReceiveCount: '1',
      SentTimestamp: SENT,
      SenderId: 'local',
      ApproximateFirstReceiveTimestamp: '0',
      MessageGroupId: 'match-completion',
      MessageDeduplicationId: messageId,
      SequenceNumber: '1',
    },
    messageAttributes: {},
    md5OfBody: '',
    eventSource: 'aws:sqs',
    eventSourceARN: 'arn:aws:sqs:eu-west-2:000000000000:match-completion-queue.fifo',
    awsRegion: 'eu-west-2',
  };
}

function event(...bodies: string[]): SQSEvent {
  return { Records: bodies.map((body, index) => record(body, `message-${index + 1}`)) };
}

function message(change: (json: Record<string, any>) => void): string {
  const json = JSON.parse(PRODUCER_MESSAGE);
  change(json);
  return JSON.stringify(json);
}

function failedIds(response: { batchItemFailures: { itemIdentifier: string }[] }): string[] {
  return response.batchItemFailures.map((failure) => failure.itemIdentifier);
}

describe('handler', () => {
  beforeEach(() => {
    persist.mockReset();
    persist.mockResolvedValue(undefined);
    keep.mockReset();
    keep.mockResolvedValue(undefined);
  });

  it('parses the producer message, ignoring fields it does not use', async () => {
    const response = await handler(event(PRODUCER_MESSAGE), context);

    expect(failedIds(response)).toEqual([]);
    expect(persist).toHaveBeenCalledOnce();
    const [matchState, usedRepository] = persist.mock.calls[0]!;
    expect(usedRepository).toBe(repository);
    expect(matchState).toEqual<MatchState>({
      matchId: 'match-123',
      matchStatus: 'COMPLETED',
      gameMode: 'REMOTE',
      initialStartingScore: 501,
      totalLegs: 3,
      initiatorUserMatchState: {
        subject: 'initiator-sub',
        name: 'Initiator',
        location: 'Leeds',
        highestCheckout: 120,
        bestLeg: 15,
        oneHundredAndEightyCount: 1,
        oneHundredAndFortyCount: 2,
        oneHundredCount: 3,
        legsWon: 2,
        totalMatchScore: 1503,
        totalMatchDartsThrown: 45,
        firstNineScore: 810,
        firstNineDartsThrown: 27,
        dartsAtDouble: 6,
        doublesHit: 2,
      },
      challengedUserMatchState: {
        subject: 'challenged-sub',
        name: 'Challenged',
        location: 'York',
        highestCheckout: 80,
        bestLeg: 18,
        oneHundredAndEightyCount: 0,
        oneHundredAndFortyCount: 1,
        oneHundredCount: 4,
        legsWon: 1,
        totalMatchScore: 1300,
        totalMatchDartsThrown: 48,
        firstNineScore: 702,
        firstNineDartsThrown: 27,
        dartsAtDouble: 4,
        doublesHit: 1,
      },
      legs: JSON.parse(PRODUCER_MESSAGE).legs,
    });
  });

  it('keeps the match in the history, with when it was sent, before the stats', async () => {
    const order: string[] = [];
    keep.mockImplementation(async () => void order.push('history'));
    persist.mockImplementation(async () => void order.push('stats'));

    await handler(event(PRODUCER_MESSAGE), context);

    expect(keep).toHaveBeenCalledOnce();
    const [matchState, completed, usedRepository] = keep.mock.calls[0]!;
    expect(matchState).toEqual(persist.mock.calls[0]![0]);
    expect(completed).toBe('2026-12-10T18:30:00.000Z');
    expect(usedRepository).toBe(historyRepository);
    expect(order).toEqual(['history', 'stats']);
  });

  it('dates a message with no sent time now, by the real clock unless given one', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T08:00:00.000Z') });
    const unsent = event(PRODUCER_MESSAGE);
    unsent.Records[0]!.attributes.SentTimestamp = '0';

    await createHandler(repository, historyRepository)(unsent, context);
    await handler(unsent, context);
    vi.useRealTimers();

    expect(keep.mock.calls.map(([, completed]) => completed)).toEqual([
      '2026-12-12T08:00:00.000Z',
      '2026-12-11T09:00:00.000Z',
    ]);
  });

  it('a history failure fails the record, without applying the stats, so it is retried', async () => {
    keep.mockRejectedValue(new Error('dynamodb unavailable'));

    const response = await handler(event(PRODUCER_MESSAGE), context);

    expect(failedIds(response)).toEqual(['message-1']);
    expect(persist).not.toHaveBeenCalled();
  });

  it('reads legs as sent, and none from a UI before the match history', async () => {
    await handler(event(message((json) => delete json.legs), message((json) => (json.legs = null))), context);

    expect(persist.mock.calls.map(([matchState]) => matchState.legs)).toEqual([[], []]);
  });

  it('reads a missing name or location as null', async () => {
    await handler(event(message((json) => delete json.initiatorUserMatchState.name)), context);

    expect(persist.mock.calls[0]![0].initiatorUserMatchState.name).toBeNull();
  });

  it('reads missing and null numbers as 0', async () => {
    const body = message((json) => {
      delete json.initiatorUserMatchState.bestLeg;
      json.initiatorUserMatchState.highestCheckout = null;
      delete json.initialStartingScore;
      // Sent by UIs from before the first 9 average.
      delete json.initiatorUserMatchState.firstNineScore;
      json.initiatorUserMatchState.firstNineDartsThrown = null;
      // And from before the checkout %.
      delete json.initiatorUserMatchState.dartsAtDouble;
      json.initiatorUserMatchState.doublesHit = null;
    });

    const response = await handler(event(body), context);

    expect(failedIds(response)).toEqual([]);
    const [matchState] = persist.mock.calls[0]!;
    expect(matchState.initiatorUserMatchState.bestLeg).toBe(0);
    expect(matchState.initiatorUserMatchState.highestCheckout).toBe(0);
    expect(matchState.initialStartingScore).toBe(0);
    expect(matchState.initiatorUserMatchState.firstNineScore).toBe(0);
    expect(matchState.initiatorUserMatchState.firstNineDartsThrown).toBe(0);
    expect(matchState.initiatorUserMatchState.dartsAtDouble).toBe(0);
    expect(matchState.initiatorUserMatchState.doublesHit).toBe(0);
  });

  it('accepts a missing matchId and matchStatus, as Jackson did', async () => {
    const body = message((json) => {
      delete json.matchId;
      delete json.matchStatus;
    });

    expect(failedIds(await handler(event(body), context))).toEqual([]);
    expect(persist).toHaveBeenCalledOnce();
  });

  it('accepts a null challenged subject', async () => {
    const body = message((json) => {
      json.gameMode = 'LOCAL';
      json.challengedUserMatchState.subject = null;
    });

    expect(failedIds(await handler(event(body), context))).toEqual([]);
    expect(persist.mock.calls[0]![0].challengedUserMatchState.subject).toBeNull();
  });

  it.each([
    ['malformed JSON', 'not json'],
    ['an unknown gameMode', message((json) => (json.gameMode = 'TOURNAMENT'))],
    ['an unknown matchStatus', message((json) => (json.matchStatus = 'PAUSED'))],
    ['a non-integer number', message((json) => (json.initiatorUserMatchState.legsWon = 1.5))],
    ['a missing player', message((json) => delete json.challengedUserMatchState)],
    ['a missing initiator subject', message((json) => delete json.initiatorUserMatchState.subject)],
    ['a leg that is not a leg', message((json) => (json.legs[0].winner = 'nobody'))],
  ])('reports %s as a batch item failure without throwing', async (_, body) => {
    const response = await handler(event(body), context);

    expect(failedIds(response)).toEqual(['message-1']);
    expect(persist).not.toHaveBeenCalled();
  });

  it('reports a persistence failure as a batch item failure', async () => {
    persist.mockRejectedValue(new Error('dynamodb unavailable'));

    const response = await handler(event(PRODUCER_MESSAGE), context);

    expect(failedIds(response)).toEqual(['message-1']);
  });

  it('logs why a record failed, since the batch processor does not', async () => {
    const error = new Error('User is not authorized to perform: dynamodb:GetItem');
    persist.mockRejectedValue(error);
    const logError = vi.spyOn(logger, 'error');

    await handler(event(PRODUCER_MESSAGE), context);

    expect(logError).toHaveBeenCalledWith(
      'Failed to process message message-1; it will be retried',
      expect.objectContaining({ messageId: 'message-1', receiveCount: '1', error }),
    );
    logError.mockRestore();
  });

  it('awaits the record handler, so a failure that happens later is still reported', async () => {
    persist.mockImplementation(
      () => new Promise((_, reject) => setTimeout(() => reject(new Error('conflict after retries')), 10)),
    );

    const response = await handler(event(PRODUCER_MESSAGE), context);

    expect(failedIds(response)).toEqual(['message-1']);
  });

  it('FIFO partial batch: after the first failure, that record and every later one are reported', async () => {
    persist.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('boom'));

    const response = await handler(event(PRODUCER_MESSAGE, PRODUCER_MESSAGE, PRODUCER_MESSAGE), context);

    expect(failedIds(response)).toEqual(['message-2', 'message-3']);
    // Record 3 is not processed out of order after record 2 failed.
    expect(persist).toHaveBeenCalledTimes(2);
  });

  it('whole batch fails: every record is reported and the handler does not throw', async () => {
    const response = await handler(event('not json', PRODUCER_MESSAGE, PRODUCER_MESSAGE), context);

    expect(failedIds(response)).toEqual(['message-1', 'message-2', 'message-3']);
    expect(persist).not.toHaveBeenCalled();
  });
});
