import { describe, expect, it } from 'vitest';
import { DynamoDbCreatorNames, type NameQuery } from '../src/creator-names';

describe('DynamoDbCreatorNames', () => {
  it.each([
    ['a name', { idpSubject: 'alice', name: 'Alice' }, 'Alice'],
    ['a null name', { idpSubject: 'alice', name: null }, undefined],
    ['no name', { idpSubject: 'alice' }, undefined],
    ['no user', undefined, undefined],
  ])('finds %s', async (_, Item, name) => {
    expect(await new DynamoDbCreatorNames(async () => ({ Item }), 'users').findName('alice')).toBe(name);
  });

  // The functions' roles refuse a read of any other attribute, or of the whole item.
  it('asks for the key and the name only', async () => {
    const queries: NameQuery[] = [];
    await new DynamoDbCreatorNames(async (query) => (queries.push(query), {}), 'users').findName('alice');
    expect(queries).toEqual([
      {
        TableName: 'users',
        Key: { idpSubject: 'alice' },
        ConsistentRead: true,
        ProjectionExpression: '#idpSubject, #name',
        ExpressionAttributeNames: { '#idpSubject': 'idpSubject', '#name': 'name' },
      },
    ]);
  });
});
