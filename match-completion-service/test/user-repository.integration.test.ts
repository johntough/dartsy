import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EMPTY_LIFETIME_STATS, type LifetimeStats, VersionConflictError } from '../src/match-completion';
import { DynamoDbUserRepository } from '../src/user-repository';

/*
 * One DynamoDB Local container for the file; each test gets its own uniquely named table with the same key schema
 * as dynamodb/init.sh, so tests don't see each other's data.
 */

let container: StartedTestContainer;
let client: DynamoDBDocumentClient;

beforeAll(async () => {
  container = await new GenericContainer('amazon/dynamodb-local:2.6.1')
    .withCommand(['-jar', 'DynamoDBLocal.jar', '-inMemory', '-sharedDb'])
    .withExposedPorts(8000)
    .start();
  client = DynamoDBDocumentClient.from(
    new DynamoDBClient({
      endpoint: `http://${container.getHost()}:${container.getMappedPort(8000)}`,
      region: 'eu-west-2',
      credentials: { accessKeyId: 'x', secretAccessKey: 'x' },
    }),
  );
});

afterAll(async () => {
  client?.destroy();
  await container?.stop();
});

const FULL_STATS: LifetimeStats = {
  gamesPlayed: 10,
  gamesWon: 6,
  highestCheckout: 121,
  bestLeg: 14,
  oneHundredPlusScores: 30,
  oneHundredFortyPlusScores: 12,
  oneHundredEightyScores: 3,
  numberOfDartsThrown: 600,
  totalScore: 15000,
};

describe('DynamoDbUserRepository', () => {
  let tableName: string;
  let repository: DynamoDbUserRepository;

  beforeEach(async () => {
    tableName = `users-${crypto.randomUUID()}`;
    await client.send(
      new CreateTableCommand({
        TableName: tableName,
        AttributeDefinitions: [{ AttributeName: 'idpSubject', AttributeType: 'S' }],
        KeySchema: [{ AttributeName: 'idpSubject', KeyType: 'HASH' }],
        BillingMode: 'PAY_PER_REQUEST',
      }),
    );
    repository = new DynamoDbUserRepository(client, tableName);
  });

  /** Shaped like the item match-engine creates on first sign-in (PUT /user/me). */
  async function putRegisteredUser(subject: string, extra: Record<string, unknown> = { version: 1 }): Promise<void> {
    await client.send(
      new PutCommand({
        TableName: tableName,
        Item: {
          idpSubject: subject,
          email: 'player@example.com',
          name: 'Player One',
          location: 'Leeds',
          roles: ['ROLE_USER'],
          ...extra,
        },
      }),
    );
  }

  async function rawItem(subject: string): Promise<Record<string, unknown> | undefined> {
    const { Item } = await client.send(
      new GetCommand({ TableName: tableName, Key: { idpSubject: subject }, ConsistentRead: true }),
    );
    return Item;
  }

  it('round trips every lifetime stats field', async () => {
    await putRegisteredUser('player-1');

    await repository.saveLifetimeStats('player-1', FULL_STATS, 1);

    expect(await repository.findById('player-1')).toEqual({
      idpSubject: 'player-1',
      lifetimeStats: FULL_STATS,
      version: 2,
    });
  });

  it('saving stats keeps every other attribute and bumps the version', async () => {
    await putRegisteredUser('player-1');

    const user = await repository.findById('player-1');
    expect(user).toEqual({ idpSubject: 'player-1', lifetimeStats: undefined, version: 1 });
    await repository.saveLifetimeStats('player-1', { ...EMPTY_LIFETIME_STATS, gamesPlayed: 1 }, user!.version);

    expect(await rawItem('player-1')).toEqual({
      idpSubject: 'player-1',
      email: 'player@example.com',
      name: 'Player One',
      location: 'Leeds',
      roles: ['ROLE_USER'],
      lifetimeStats: { ...EMPTY_LIFETIME_STATS, gamesPlayed: 1 },
      version: 2,
    });
  });

  it('writes exactly the nine stats fields', async () => {
    await putRegisteredUser('player-1');
    const withExtra = { ...FULL_STATS, notAStat: 42 } as LifetimeStats;

    await repository.saveLifetimeStats('player-1', withExtra, 1);

    const stored = (await rawItem('player-1'))?.lifetimeStats as Record<string, unknown>;
    expect(Object.keys(stored).sort()).toEqual(Object.keys(EMPTY_LIFETIME_STATS).sort());
  });

  it('a save from an out-of-date version is rejected', async () => {
    await putRegisteredUser('player-1');
    const staleVersion = (await repository.findById('player-1'))!.version;

    // Another stats update (e.g. a retried message) saves first: version 1 -> 2.
    const firstStats = { ...FULL_STATS, gamesPlayed: 1 };
    await repository.saveLifetimeStats('player-1', firstStats, staleVersion);

    await expect(repository.saveLifetimeStats('player-1', FULL_STATS, staleVersion)).rejects.toBeInstanceOf(
      VersionConflictError,
    );
    expect(await rawItem('player-1')).toMatchObject({ lifetimeStats: firstStats, version: 2 });
  });

  it("a profile edit between the read and the write doesn't conflict, and both changes survive", async () => {
    await putRegisteredUser('player-1');
    const readVersion = (await repository.findById('player-1'))!.version;

    // match-engine saves a profile edit: only name and location, version untouched (its D7).
    await client.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { idpSubject: 'player-1' },
        UpdateExpression: 'SET #name = :name, #location = :location',
        ExpressionAttributeNames: { '#name': 'name', '#location': 'location' },
        ExpressionAttributeValues: { ':name': 'Renamed', ':location': 'York' },
      }),
    );

    await repository.saveLifetimeStats('player-1', FULL_STATS, readVersion);

    expect(await rawItem('player-1')).toMatchObject({
      name: 'Renamed',
      location: 'York',
      lifetimeStats: FULL_STATS,
      version: 2,
    });
  });

  it('a save to a user with no version attribute sets it to 1', async () => {
    await putRegisteredUser('player-1', {});
    const user = await repository.findById('player-1');
    expect(user?.version).toBeUndefined();

    await repository.saveLifetimeStats('player-1', FULL_STATS, undefined);

    expect(await rawItem('player-1')).toMatchObject({ version: 1, lifetimeStats: FULL_STATS });
  });

  it('a save without a version is rejected once the user has one', async () => {
    await putRegisteredUser('player-1');

    await expect(repository.saveLifetimeStats('player-1', FULL_STATS, undefined)).rejects.toBeInstanceOf(
      VersionConflictError,
    );
  });

  it('a save for a user that does not exist fails and creates nothing', async () => {
    await expect(repository.saveLifetimeStats('missing', FULL_STATS, 1)).rejects.toBeInstanceOf(VersionConflictError);
    await expect(repository.saveLifetimeStats('missing', FULL_STATS, undefined)).rejects.toBeInstanceOf(
      VersionConflictError,
    );

    expect(await rawItem('missing')).toBeUndefined();
  });

  it('missing stats fields read as 0', async () => {
    await putRegisteredUser('player-1', { version: 3, lifetimeStats: { gamesPlayed: 4, highestCheckout: 80 } });

    expect((await repository.findById('player-1'))?.lifetimeStats).toEqual({
      ...EMPTY_LIFETIME_STATS,
      gamesPlayed: 4,
      highestCheckout: 80,
    });
  });

  it('findById returns nothing for a missing user', async () => {
    expect(await repository.findById('missing')).toBeUndefined();
  });
});
