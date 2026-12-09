import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { beforeEach, describe, expect, it } from 'vitest';
import { ACTIVE_TTL_SECONDS, DynamoDbMatchRepository, FINISHED_TTL_SECONDS } from '../src/match-repository';
import { useDynamoDbLocal } from './dynamodb-local';
import { storedMatch } from './fakes';

const NOW = new Date('2026-12-03T12:00:00Z');
const NOW_SECONDS = NOW.getTime() / 1000;

const dynamo = useDynamoDbLocal();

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
    expect(item).toMatchObject({ matchId: 'm1', matchStatus: 'IN_PROGRESS', expiresAt: NOW_SECONDS + ACTIVE_TTL_SECONDS });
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

  it('returns undefined for an unknown match', async () => {
    expect(await repositoryAt(NOW).findById('missing')).toBeUndefined();
  });
});
