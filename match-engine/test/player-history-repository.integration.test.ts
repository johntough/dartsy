import { PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { DELETE_BATCH, DynamoDbPlayerHistory } from '../src/player-history-repository';
import { useDynamoDbLocal } from './dynamodb-local';

const dynamo = useDynamoDbLocal();

async function put(tableName: string, items: Record<string, string>[]) {
  await Promise.all(items.map((Item) => dynamo.client.send(new PutCommand({ TableName: tableName, Item }))));
}

const itemsIn = async (tableName: string) => (await dynamo.client.send(new ScanCommand({ TableName: tableName }))).Items;

describe('DynamoDbPlayerHistory', () => {
  it("deletes a player's games a batch at a time, with their personal best, and nobody else's", async () => {
    const tableName = await dynamo.createRoundTheBoardHistoryTable();
    const games = Array.from({ length: DELETE_BATCH }, (_, i) => ({ idpSubject: 'alice', gameId: `g${i}`, completedAt: '2026-12-10' }));
    const bobs = { idpSubject: 'bob', gameId: 'g1', completedAt: '2026-12-10' };
    // The personal best has no completedAt, so it's in no index.
    await put(tableName, [...games, { idpSubject: 'alice', gameId: '#best' }, bobs]);
    const history = new DynamoDbPlayerHistory(dynamo.client, tableName, 'gameId');

    expect(await history.deleteSome('alice')).toBe(true);
    expect(await itemsIn(tableName)).toHaveLength(2);
    expect(await history.deleteSome('alice')).toBe(false);

    expect(await itemsIn(tableName)).toEqual([bobs]);
    expect(await history.deleteSome('alice')).toBe(false);
  });

  it('deletes matches, whose key is matchId', async () => {
    const tableName = await dynamo.createMatchHistoryTable();
    await put(tableName, [{ idpSubject: 'alice', matchId: 'm1', completedAt: '2026-12-10' }]);

    expect(await new DynamoDbPlayerHistory(dynamo.client, tableName, 'matchId').deleteSome('alice')).toBe(false);

    expect(await itemsIn(tableName)).toEqual([]);
  });
});
