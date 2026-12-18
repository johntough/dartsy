import { TransactionCanceledException, TransactionConflictException } from '@aws-sdk/client-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { DynamoDbTournamentRepository, lostToAnotherWrite } from '../src/tournament-repository';
import { storedTournament } from './fakes';

/** Errors DynamoDB Local doesn't give on demand. The rest is in the integration tests. */

const canceled = (...codes: string[]) =>
  new TransactionCanceledException({ $metadata: {}, message: 'cancelled', CancellationReasons: codes.map((Code) => ({ Code })) });

describe('lostToAnotherWrite', () => {
  it.each([
    [['None', 'ConditionalCheckFailed'], true],
    [['TransactionConflict', 'None', 'None'], true],
    [['TransactionConflict', 'ConditionalCheckFailed'], true],
    [['ConditionalCheckFailed', 'ThrottlingError'], false],
    [['ValidationError'], false],
    [['None'], false],
    [[], false],
  ])('for a transaction cancelled with %j is %s', (codes, lost) => {
    expect(lostToAnotherWrite(canceled(...codes))).toBe(lost);
  });

  it('is false for anything else', () => {
    expect(lostToAnotherWrite(new Error('no'))).toBe(false);
    expect(lostToAnotherWrite(new TransactionCanceledException({ $metadata: {}, message: 'no reasons' }))).toBe(false);
  });
});

describe('replace', () => {
  const failing = (error: Error) => {
    const client = { send: () => Promise.reject(error) } as unknown as DynamoDBDocumentClient;
    return new DynamoDbTournamentRepository(client, { tournaments: 't', venues: 'v', scoring: 's' });
  };

  it('loses to a board being saved at the same moment, so the organiser tries again', async () => {
    const conflict = new TransactionConflictException({ $metadata: {}, message: 'conflict' });

    expect(await failing(conflict).replace(storedTournament(), 1)).toBe(false);
    expect(await failing(canceled('TransactionConflict', 'None')).replace(storedTournament(), 1, { matchIndex: 0 })).toBe(false);
    await expect(failing(canceled('ThrottlingError')).replace(storedTournament(), 1, { matchIndex: 0 })).rejects.toThrow();
  });
});
