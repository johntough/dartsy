import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { beforeEach, describe, expect, it } from 'vitest';
import { ACTIVE_TTL_SECONDS, DynamoDbMatchRepository, FINISHED_TTL_SECONDS } from '../src/match-repository';
import { useDynamoDbLocal } from './dynamodb-local';
import { storedMatch } from './fakes';
import { matchRepositoryContract } from './match-repository-contract';

const NOW = new Date('2026-12-03T12:00:00Z');
const NOW_SECONDS = NOW.getTime() / 1000;

const dynamo = useDynamoDbLocal();

matchRepositoryContract('DynamoDB', async () => {
  const tableName = await dynamo.createTable('matches', 'matchId');
  return new DynamoDbMatchRepository(dynamo.client, tableName, () => NOW);
});

describe('DynamoDbMatchRepository', () => {
  let tableName: string;

  beforeEach(async () => {
    tableName = await dynamo.createTable('matches', 'matchId');
  });

  function repositoryAt(instant: Date) {
    return new DynamoDbMatchRepository(dynamo.client, tableName, () => instant);
  }

  async function storedItem(matchId: string) {
    const { Item } = await dynamo.client.send(new GetCommand({ TableName: tableName, Key: { matchId } }));
    return Item;
  }

  it('round-trips the match state', async () => {
    const match = storedMatch((json) => {
      json.initiatorUserMatchState.scores = [{ userSubject: 'alice', roundIndex: 1, roundScore: 60, winningScore: false }];
      json.initiatorUserMatchState.legsWon = 1;
    });

    await repositoryAt(NOW).save(match);

    expect(await repositoryAt(NOW).findById('m1')).toEqual(match);
  });

  it('stores the state as JSON with the status copied out, and expires an active match after the active TTL', async () => {
    await repositoryAt(NOW).save(storedMatch());

    const item = await storedItem('m1');
    expect(item).toMatchObject({
      matchId: 'm1',
      matchStatus: 'IN_PROGRESS',
      legsPlayed: 0,
      expiresAt: NOW_SECONDS + ACTIVE_TTL_SECONDS,
    });
    expect(JSON.parse(item!.state)).toEqual(storedMatch());
    expect(ACTIVE_TTL_SECONDS).toBe(24 * 3600);
  });

  it('expires a completed match after the finished TTL', async () => {
    await repositoryAt(NOW).save(storedMatch((json) => (json.matchStatus = 'COMPLETED')));

    expect((await storedItem('m1'))!.expiresAt).toBe(NOW_SECONDS + FINISHED_TTL_SECONDS);
    expect(FINISHED_TTL_SECONDS).toBe(3600);
  });

  it('pushes the expiry forward on each save', async () => {
    await repositoryAt(NOW).save(storedMatch());
    const later = new Date(NOW.getTime() + 20 * 3600 * 1000);
    await repositoryAt(later).save(storedMatch());

    expect((await storedItem('m1'))!.expiresAt).toBe(later.getTime() / 1000 + ACTIVE_TTL_SECONDS);
  });

  it('treats an expired match as absent, even before DynamoDB deletes it', async () => {
    await repositoryAt(NOW).save(storedMatch());

    const justBefore = new Date((NOW_SECONDS + ACTIVE_TTL_SECONDS - 1) * 1000);
    const atExpiry = new Date((NOW_SECONDS + ACTIVE_TTL_SECONDS) * 1000);

    expect(await repositoryAt(justBefore).findById('m1')).toBeDefined();
    expect(await repositoryAt(atExpiry).findById('m1')).toBeUndefined();
    expect(await storedItem('m1')).toBeDefined(); // still physically present
  });

  it('stores the legs played, for the save condition', async () => {
    await repositoryAt(NOW).save(storedMatch((json) => {
      json.initiatorUserMatchState.legsWon = 2;
      json.challengedUserMatchState.legsWon = 1;
    }));

    expect((await storedItem('m1'))!.legsPlayed).toBe(3);
  });

  it('saves over an item stored before legsPlayed was, unless it is completed', async () => {
    const before = (matchId: string, status: string) =>
      dynamo.client.send(
        new PutCommand({
          TableName: tableName,
          Item: { matchId, matchStatus: status, state: JSON.stringify(storedMatch((json) => (json.matchId = matchId))) },
        }),
      );
    await before('m1', 'IN_PROGRESS');
    await before('m2', 'COMPLETED');

    expect(await repositoryAt(NOW).save(storedMatch())).toBe(true);
    expect(await repositoryAt(NOW).save(storedMatch((json) => (json.matchId = 'm2')))).toBe(false);
  });

  it('fails clearly on a stored state it cannot read', async () => {
    await dynamo.client.send(
      new PutCommand({ TableName: tableName, Item: { matchId: 'm1', matchStatus: 'IN_PROGRESS', state: 'not json' } }),
    );

    await expect(repositoryAt(NOW).findById('m1')).rejects.toThrow('Stored state for match m1 could not be read');
  });

  it('passes on an error other than a failed condition', async () => {
    const noTable = new DynamoDbMatchRepository(dynamo.client, `missing-${crypto.randomUUID()}`, () => NOW);

    await expect(noTable.save(storedMatch())).rejects.toMatchObject({ name: 'ResourceNotFoundException' });
  });
});
