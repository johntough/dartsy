import { ConditionalCheckFailedException, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { BatchGetCommand, BatchWriteCommand, GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DynamoDbLeagueRepository } from '../src/league-repository';
import type { StoredCode } from '@dartsy/shared/creation-codes';
import type { StoredLeague } from '../src/league';
import { putCode, useDynamoDbLocal } from './dynamodb-local';
import { LEAGUE_ID, SEASON_ID, listedSeason, storedCode, storedDivision, storedLeague, storedResult, storedSeason, uuid } from './fakes';
import { leagueRepositoryContract } from './league-repository-contract';

const dynamo = useDynamoDbLocal();
async function setUp() {
  const table = await dynamo.createLeaguesTable();
  const repository = new DynamoDbLeagueRepository(dynamo.client, table);
  const addCode = (codeHash: string, code: StoredCode) => putCode(dynamo.client, table, codeHash, code);
  /** With a new code. */
  const create = async (league: StoredLeague) => {
    const codeHash = crypto.randomUUID();
    await addCode(codeHash, storedCode());
    return repository.create(league, { codeHash, usedAt: '2026-12-27T12:00:00.000Z' });
  };
  return { table, repository, addCode, create };
}


// Against the table and indexes as infra and dynamodb/init.sh create them: the transactions, conditions and indexes are
// what the fake can't prove.
leagueRepositoryContract('DynamoDB', setUp);

afterEach(() => vi.restoreAllMocks());

/** Answers the next `count` requests of one kind with `answer` instead of sending them. */
function intercept(kind: abstract new (...args: never[]) => object, answer: (input: any) => unknown, count = 1) {
  const send = dynamo.client.send.bind(dynamo.client) as (command: any) => Promise<any>;
  let left = count;
  const calls: any[] = [];
  vi.spyOn(dynamo.client, 'send').mockImplementation(async (command: { input: any }) => {
    const { input } = command;
    if (!(command instanceof kind)) return send(command);
    calls.push(input);
    return left-- > 0 ? answer(input) : send(command);
  });
  return calls;
}

describe('DynamoDbLeagueRepository', () => {
  it('passes on any failure but another write getting in first', async () => {
    const missing = new DynamoDbLeagueRepository(dynamo.client, 'no-such-table');
    await expect(missing.create(storedLeague(), { codeHash: 'hash', usedAt: '' })).rejects.toThrow();
    await expect(missing.replace(storedLeague(), 1)).rejects.toThrow();
  });

  it.each([
    ['throttled', ['ThrottlingError', 'ConditionalCheckFailed']],
    ['for no reason given', undefined],
  ])('passes on a transaction cancelled %s, rather than call it a lost race', async (_, codes) => {
    const { repository, create } = await setUp();
    const reasons = codes === undefined ? {} : { CancellationReasons: codes.map((Code) => ({ Code })) };
    intercept(TransactWriteCommand, () => {
      throw new TransactionCanceledException({ $metadata: {}, message: 'cancelled', ...reasons });
    });
    await expect(create(storedLeague())).rejects.toThrow(TransactionCanceledException);
  });

  /** Another write changing the same item at that very moment. */
  const conflict = () => {
    throw new TransactionCanceledException({
      $metadata: {},
      message: 'cancelled',
      CancellationReasons: [{ Code: 'TransactionConflict' }, {}],
    });
  };

  it('tries again when another write is changing the same item', async () => {
    const { repository, create } = await setUp();
    const calls = intercept(TransactWriteCommand, conflict, 2);
    expect(await create(storedLeague())).toBe('created');
    expect(calls).toHaveLength(3);
  });

  it('takes it as a lost race after five times', async () => {
    const { repository, create } = await setUp();
    const calls = intercept(TransactWriteCommand, conflict, 5);
    expect(await repository.replace(storedLeague(), 1)).toBe('stale');
    expect(calls).toHaveLength(5);
  });

  // DynamoDB Local is always consistent, so what's checked is what's asked for.
  it('reads eventually consistently unless asked to read strongly', async () => {
    const { repository, create } = await setUp();
    const calls = intercept(GetCommand, () => ({}), 0);
    for (const consistent of [undefined, true]) {
      await repository.find(LEAGUE_ID, consistent);
      await repository.findSeason(LEAGUE_ID, SEASON_ID, consistent);
      await repository.findDivision(LEAGUE_ID, SEASON_ID, 1, consistent);
    }
    expect(calls.map((input) => input.ConsistentRead)).toEqual([false, false, false, true, true, true]);
    vi.restoreAllMocks();
    const queries = intercept(QueryCommand, () => ({}), 0);
    for (const consistent of [undefined, true]) await repository.findPlayedDivision(LEAGUE_ID, SEASON_ID, 1, consistent);
    expect(queries.map((input) => input.ConsistentRead)).toEqual([false, true]);
  });

  it('keeps only a summary in the index the lists read', async () => {
    const { table, repository, create } = await setUp();
    await create(storedLeague({ seasons: [listedSeason('live')] }));
    const { Item } = await dynamo.client.send(new GetCommand({ TableName: table, Key: { leagueId: LEAGUE_ID, itemKey: 'LEAGUE' } }));
    expect(Item).toMatchObject({ listing: 'active', nameOrder: `east-leeds-darts#${LEAGUE_ID}` });
    // expiresAt would have the table's TTL delete it.
    expect(Item).not.toHaveProperty('expiresAt');
    expect(JSON.stringify(await repository.list('active'))).not.toContain('subject');
  });

  it('has the table drop an invitation once it expires, by its TTL in seconds', async () => {
    const { table, repository, create } = await setUp();
    await create(storedLeague());
    const expiresAt = '2027-01-02T12:00:00.500Z';
    await repository.addInvitation(storedLeague({ version: 2 }), 1, { invitationId: 'i-1', codeHash: 'hash-1', createdAt: '', expiresAt });
    const { Item } = await dynamo.client.send(new GetCommand({ TableName: table, Key: { leagueId: 'INVITE#hash-1', itemKey: 'INVITE' } }));
    expect(Item).toEqual({ leagueId: 'INVITE#hash-1', itemKey: 'INVITE', target: LEAGUE_ID, expiresAt: Date.parse('2027-01-02T12:00:00Z') / 1000 });
  });

  it('finds more leagues than one request can read', async () => {
    const { repository, create } = await setUp();
    const leagues = Array.from({ length: 101 }, (_, n) => storedLeague({ leagueId: uuid(n), addresses: [`league-${n}`] }));
    await Promise.all(leagues.map((league) => create(league)));
    expect(await repository.findByAdministrator('alice')).toHaveLength(101);
  });

  it("asks again for leagues DynamoDB had no throughput for, and gives up after five times", async () => {
    const { repository, create } = await setUp();
    await create(storedLeague());
    intercept(BatchGetCommand, (input) => ({ UnprocessedKeys: input.RequestItems }));
    expect(await repository.findByAdministrator('alice')).toEqual([storedLeague()]);
    vi.restoreAllMocks();
    const calls = intercept(BatchGetCommand, (input) => ({ UnprocessedKeys: input.RequestItems }), 5);
    await expect(repository.findByAdministrator('alice')).rejects.toThrow("couldn't be read");
    expect(calls).toHaveLength(5);
  });

  it('has more to delete when DynamoDB had no throughput for some of it', async () => {
    const { repository, create } = await setUp();
    await create(storedLeague());
    await repository.createSeason(storedLeague({ version: 2 }), 1, storedSeason(), [storedDivision(1)]);
    intercept(BatchWriteCommand, (input) => ({ UnprocessedItems: input.RequestItems }));
    expect(await repository.deleteSomeContents(LEAGUE_ID)).toBe(true);
    expect(await repository.deleteSomeContents(LEAGUE_ID)).toBe(false);
    expect(await repository.findSeason(LEAGUE_ID, SEASON_ID)).toBeUndefined();
  });
});

describe('replaceChangedBy', () => {
  async function withResult() {
    const { repository, create } = await setUp();
    await create(storedLeague());
    const live = storedLeague({ seasons: [listedSeason('live')], version: 2 });
    await repository.createSeason(live, 1, storedSeason({ status: 'live' }), [storedDivision(1)]);
    await repository.saveResult(storedResult(1, { changedBy: 'Alice' }), null);
    return repository;
  }

  it('passes over a result changed since it was read, and passes on any other error', async () => {
    const repository = await withResult();
    const failWith = (error: Error) => intercept(UpdateCommand, () => Promise.reject(error));

    failWith(new ConditionalCheckFailedException({ message: 'changed', $metadata: {} }));
    await expect(repository.replaceChangedBy(LEAGUE_ID, 'Alice', 'Deleted player')).resolves.toBeUndefined();
    vi.restoreAllMocks();
    failWith(new Error('unavailable'));
    await expect(repository.replaceChangedBy(LEAGUE_ID, 'Alice', 'Deleted player')).rejects.toThrow('unavailable');
  });
});
