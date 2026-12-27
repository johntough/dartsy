import { TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { BatchWriteCommand, DeleteCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DynamoDbTournamentRepository } from '../src/tournament-repository';
import { scoringOf, storedTournament } from './fakes';
import { createTournament, putCode, useDynamoDbLocal } from './dynamodb-local';
import { tournamentRepositoryContract } from './tournament-repository-contract';

const dynamo = useDynamoDbLocal();
const NO_TABLES = { tournaments: 'no-such-tournaments', venues: 'no-such-venues', scoring: 'no-such-scoring' };

// Against tables and indexes as infra and dynamodb/init.sh create them: the transactions, the conditions, the
// indexes' start keys are what the fake can't prove.
tournamentRepositoryContract('DynamoDB', async () => {
  const tables = await dynamo.createTournamentTables();
  return {
    repository: new DynamoDbTournamentRepository(dynamo.client, tables),
    addCode: (codeHash, code) => putCode(dynamo.client, tables.scoring, codeHash, code),
  };
});

describe('DynamoDbTournamentRepository errors', () => {
  // Tables that don't exist: every call fails with something other than a failed condition, which must not be read
  // as one.
  const missing = () => new DynamoDbTournamentRepository(dynamo.client, NO_TABLES);

  it('passes on any failure but a taken ID when creating', async () => {
    await expect(missing().create(storedTournament(), 'hash')).rejects.toThrow();
  });

  it('passes on any failure but a stale version when replacing', async () => {
    await expect(missing().replace(storedTournament(), 1)).rejects.toThrow();
  });

  it('passes on any failure but an already-deleted tournament when deleting', async () => {
    await expect(missing().delete(storedTournament())).rejects.toThrow();
  });

  // DynamoDB Local is always consistent, so what's checked is what's asked for.
  it('reads eventually consistently unless asked to read strongly', async () => {
    const tables = await dynamo.createTournamentTables();
    const repository = new DynamoDbTournamentRepository(dynamo.client, tables);
    const send = vi.spyOn(dynamo.client, 'send');

    await repository.find(storedTournament().tournamentId);
    await repository.find(storedTournament().tournamentId, true);

    expect(send.mock.calls.map(([command]) => (command.input as { ConsistentRead?: boolean }).ConsistentRead)).toEqual([
      false,
      true,
    ]);
    send.mockRestore();
  });

  it("fails a delete whose venue has gone, rather than make a venue with no name", async () => {
    const tables = await dynamo.createTournamentTables();
    const repository = new DynamoDbTournamentRepository(dynamo.client, tables);
    await createTournament(dynamo.client, tables, storedTournament());
    await dynamo.client.send(new DeleteCommand({ TableName: tables.venues, Key: { scope: 'VENUE', venueKey: 'the-crown' } }));

    await expect(repository.delete(storedTournament())).rejects.toThrow(TransactionCanceledException);
    expect(await repository.find(storedTournament().tournamentId)).toBeDefined();
  });
});

describe('tournament scoring items', () => {
  const ID = storedTournament().tournamentId;
  const OTHER = '00000000-0000-4000-8000-000000000002';
  let scoring: string;
  let tables: Awaited<ReturnType<typeof dynamo.createTournamentTables>>;
  let repository: DynamoDbTournamentRepository;

  beforeEach(async () => {
    tables = await dynamo.createTournamentTables();
    scoring = tables.scoring;
    repository = new DynamoDbTournamentRepository(dynamo.client, tables);
  });
  afterEach(() => vi.restoreAllMocks());

  const put = (itemKey: string, item: Record<string, unknown> = {}, tournamentId = ID) =>
    dynamo.client.send(new PutCommand({ TableName: scoring, Item: { tournamentId, itemKey, ...item } }));
  const items = async (tournamentId = ID) => {
    const { Items = [] } = await dynamo.client.send(
      new QueryCommand({ TableName: scoring, KeyConditionExpression: 'tournamentId = :id', ExpressionAttributeValues: { ':id': tournamentId } }),
    );
    return Items;
  };
  const live = { matchIndex: 1, attempt: 4, legs: { top: 2, bottom: 0 } };

  it("reads a tournament's boards, and nothing of its matches, other tournaments or the devices' secrets", async () => {
    await put('BOARD#1', { tokenHash: 'secret', pairedAt: '2026-12-16T19:00:00.000Z', lastSeenAt: '2026-12-16T19:30:00.000Z', live });
    await put('BOARD#2', { pairingCodeHash: 'secret', live: null });
    await put('MATCH#0001', { status: 'live' });
    await put('BOARD#3', {}, OTHER);

    expect(await repository.boards(ID)).toEqual([
      { board: 1, paired: true, pairedAt: '2026-12-16T19:00:00.000Z', lastSeenAt: '2026-12-16T19:30:00.000Z', live },
      { board: 2, paired: false, pairedAt: null, lastSeenAt: null, live: null },
    ]);
  });

  it("discards an abandoned match's scores with the change, leaving its board paired", async () => {
    await createTournament(dynamo.client, tables, storedTournament({ scoring: scoringOf() }));
    await put('BOARD#2', { tokenHash: 'hash', live });
    await put('MATCH#0001');
    await put('MATCH#0000');

    expect(await repository.replace(storedTournament({ version: 2 }), 1, { matchIndex: 1, board: 2 })).toBe(true);

    expect(await items()).toEqual([
      { tournamentId: ID, itemKey: 'BOARD#2', tokenHash: 'hash' },
      { tournamentId: ID, itemKey: 'MATCH#0000' },
    ]);
  });

  it("discards a corrected match's scores, touching no board, and nothing at all from a stale version", async () => {
    await createTournament(dynamo.client, tables, storedTournament());
    await put('BOARD#2', { live });
    await put('MATCH#0001');

    expect(await repository.replace(storedTournament({ version: 3 }), 2, { matchIndex: 1 })).toBe(false);
    expect(await items()).toHaveLength(2);
    expect(await repository.replace(storedTournament({ version: 2 }), 1, { matchIndex: 1 })).toBe(true);
    expect(await items()).toEqual([{ tournamentId: ID, itemKey: 'BOARD#2', live }]);
  });

  it("deletes every one of a tournament's items, over several pages and batches, and no other tournament's", async () => {
    // Over 1 MB, so the Query takes more than one page.
    const legs = 'x'.repeat(30_000);
    await Promise.all(Array.from({ length: 40 }, (_, i) => put(`MATCH#${String(i).padStart(4, '0')}`, { legs })));
    await put('BOARD#1');
    await put('BOARD#1', {}, OTHER);

    await repository.deleteScores(ID);
    await repository.deleteScores(ID);

    expect(await items()).toEqual([]);
    expect(await items(OTHER)).toHaveLength(1);
  });

  /** Makes the first `times` batch deletes do nothing, and hand everything back, as DynamoDB does with no throughput. */
  function throttleBatches(times: number) {
    const send = dynamo.client.send.bind(dynamo.client) as (command: unknown) => Promise<unknown>;
    let batches = 0;
    vi.spyOn(dynamo.client, 'send').mockImplementation((async (command: unknown) => {
      if (command instanceof BatchWriteCommand && batches++ < times) return { UnprocessedItems: command.input.RequestItems };
      return send(command);
    }) as never);
  }

  it('sends again what DynamoDB had no throughput to delete', async () => {
    await put('BOARD#1');
    throttleBatches(2);

    await repository.deleteScores(ID);

    expect(await items()).toEqual([]);
  });

  it('gives up in the end, so the delete fails and can be sent again', async () => {
    await put('BOARD#1');
    throttleBatches(5);

    await expect(repository.deleteScores(ID)).rejects.toThrow("1 tournament scoring items couldn't be deleted yet");
    await repository.deleteScores(ID);
    expect(await items()).toEqual([]);
  });
});
