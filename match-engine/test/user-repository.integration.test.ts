import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { beforeEach, describe, expect, it } from 'vitest';
import { DynamoDbUserRepository, EMPTY_LIFETIME_STATS, type NewUser } from '../src/user-repository';
import { useDynamoDbLocal } from './dynamodb-local';
import { userRepositoryContract } from './user-repository-contract';

const dynamo = useDynamoDbLocal();

userRepositoryContract('DynamoDB', async () => {
  const tableName = await dynamo.createTable('users', 'idpSubject');
  return {
    repository: new DynamoDbUserRepository(dynamo.client, tableName),
    // As the item is stored: absent attributes rather than nulls, and a version, which findById never returns.
    seed: async (user) => {
      const present = Object.entries(user).filter(([, value]) => value !== null);
      await dynamo.client.send(
        new PutCommand({ TableName: tableName, Item: { ...Object.fromEntries(present), version: 3 } }),
      );
    },
  };
});

const FULL_STATS = {
  gamesPlayed: 10,
  gamesWon: 6,
  highestCheckout: 121,
  bestLeg: 14,
  oneHundredPlusScores: 30,
  oneHundredFortyPlusScores: 12,
  oneHundredEightyScores: 3,
  numberOfDartsThrown: 600,
  totalScore: 15000,
  firstNineScore: 4200,
  firstNineDartsThrown: 270,
  dartsAtDouble: 40,
  doublesHit: 15,
};

describe('DynamoDbUserRepository', () => {
  let tableName: string;
  let repository: DynamoDbUserRepository;

  beforeEach(async () => {
    tableName = await dynamo.createTable('users', 'idpSubject');
    repository = new DynamoDbUserRepository(dynamo.client, tableName);
  });

  function newUser(change: Partial<NewUser> = {}): NewUser {
    return { idpSubject: 'player-1', email: 'player@example.com', name: 'Player One', roles: ['ROLE_USER'], ...change };
  }

  async function putItem(item: Record<string, unknown>): Promise<void> {
    await dynamo.client.send(new PutCommand({ TableName: tableName, Item: item }));
  }

  async function storedItem(idpSubject = 'player-1') {
    const { Item } = await dynamo.client.send(new GetCommand({ TableName: tableName, Key: { idpSubject } }));
    return Item;
  }

  describe('create', () => {
    it('stores a new user at version 1', async () => {
      expect(await repository.create(newUser())).toBe(true);

      expect(await storedItem()).toEqual({
        idpSubject: 'player-1',
        email: 'player@example.com',
        name: 'Player One',
        roles: ['ROLE_USER'],
        version: 1,
      });
    });

    it('leaves a null email or name out of the item', async () => {
      await repository.create(newUser({ email: null, name: null }));

      expect(await storedItem()).toEqual({ idpSubject: 'player-1', roles: ['ROLE_USER'], version: 1 });
    });

    it('does not overwrite an existing user', async () => {
      await putItem({ idpSubject: 'player-1', name: 'Existing', location: 'Leeds', lifetimeStats: FULL_STATS, version: 4 });

      expect(await repository.create(newUser({ name: 'New Name' }))).toBe(false);

      expect(await storedItem()).toMatchObject({ name: 'Existing', location: 'Leeds', lifetimeStats: FULL_STATS, version: 4 });
    });
  });

  describe('findById', () => {
    it('reads every field, and never version', async () => {
      await putItem({
        idpSubject: 'player-1',
        email: 'player@example.com',
        name: 'Player One',
        location: 'Leeds',
        roles: ['ROLE_USER'],
        lifetimeStats: FULL_STATS,
        version: 3,
      });

      expect(await repository.findById('player-1')).toEqual({
        idpSubject: 'player-1',
        email: 'player@example.com',
        name: 'Player One',
        location: 'Leeds',
        roles: ['ROLE_USER'],
        lifetimeStats: FULL_STATS,
        tournamentEmails: true,
      });
    });

    it('reads absent attributes as null, and absent stats fields as 0', async () => {
      await putItem({ idpSubject: 'player-1', lifetimeStats: { gamesPlayed: 4, gamesWon: 2 } });

      expect(await repository.findById('player-1')).toEqual({
        idpSubject: 'player-1',
        email: null,
        name: null,
        location: null,
        roles: null,
        lifetimeStats: { ...EMPTY_LIFETIME_STATS, gamesPlayed: 4, gamesWon: 2 },
        tournamentEmails: true,
      });
    });
  });

  describe('updateProfile', () => {
    it('changes name and location, and leaves lifetimeStats, roles, email and version untouched', async () => {
      // Shaped like a user created on first sign-in and since updated by match-completion-service.
      const before = {
        idpSubject: 'player-1',
        email: 'player@example.com',
        name: 'Old Name',
        roles: ['ROLE_USER'],
        lifetimeStats: FULL_STATS,
        version: 3,
      };
      await putItem(before);

      expect(await repository.updateProfile('player-1', { name: 'New Name', location: 'York' })).toBe(true);

      expect(await storedItem()).toEqual({ ...before, name: 'New Name', location: 'York' });
    });

    it('removes a field set to null, so it reads back as null', async () => {
      await putItem({ idpSubject: 'player-1', name: 'Old Name', location: 'Leeds', version: 1 });

      await repository.updateProfile('player-1', { name: 'New Name', location: null });

      expect(await storedItem()).toEqual({ idpSubject: 'player-1', name: 'New Name', version: 1 });
      expect((await repository.findById('player-1'))!.location).toBeNull();
    });

    it('accepts both fields null', async () => {
      await putItem({ idpSubject: 'player-1', name: 'Old Name', location: 'Leeds' });

      expect(await repository.updateProfile('player-1', { name: null, location: null })).toBe(true);
      expect(await storedItem()).toEqual({ idpSubject: 'player-1' });
    });

    it('passes on an error other than a failed condition', async () => {
      const noTable = new DynamoDbUserRepository(dynamo.client, `missing-${crypto.randomUUID()}`);

      await expect(noTable.updateProfile('player-1', { name: 'x', location: null })).rejects.toMatchObject({
        name: 'ResourceNotFoundException',
      });
      await expect(noTable.create(newUser())).rejects.toMatchObject({ name: 'ResourceNotFoundException' });
    });
  });
});
