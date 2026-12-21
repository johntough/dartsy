import { readFileSync } from 'node:fs';
import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { Context, SQSEvent } from 'aws-lambda';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHandler } from '../src/handler';
import { toHistoryItem } from '../src/match-history';
import { DynamoDbMatchHistoryRepository } from '../src/match-history-repository';
import { MatchStateSchema } from '../src/match-state';
import {
  EMPTY_LIFETIME_STATS,
  type LifetimeStats,
  type UserRepository,
  VersionConflictError,
} from '../src/match-completion';
import { DynamoDbBobs27Repository } from '../src/bobs-27-repository';
import { DynamoDbCricketRepository } from '../src/cricket-repository';
import { DynamoDbFinish121Repository } from '../src/finish-121-repository';
import { createPracticeHandler } from '../src/round-the-board-handler';
import { DynamoDbRoundTheBoardRepository } from '../src/round-the-board-repository';
import { DynamoDbUserRepository } from '../src/user-repository';
import { userRepositoryContract } from './support/user-repository-contract';

/*
 * One DynamoDB Local container for the file; each test gets its own uniquely named table with the same key schema
 * as dynamodb/init.sh, so tests don't see each other's data.
 */

/** A new empty users table, as dynamodb/init.sh creates it. */
async function createUsersTable(): Promise<string> {
  const tableName = `users-${crypto.randomUUID()}`;
  await client.send(
    new CreateTableCommand({
      TableName: tableName,
      AttributeDefinitions: [{ AttributeName: 'idpSubject', AttributeType: 'S' }],
      KeySchema: [{ AttributeName: 'idpSubject', KeyType: 'HASH' }],
      BillingMode: 'PAY_PER_REQUEST',
    }),
  );
  return tableName;
}

/** A new empty match history table, with its index, as dynamodb/init.sh creates it. */
async function createMatchHistoryTable(): Promise<string> {
  const tableName = `match-history-${crypto.randomUUID()}`;
  await client.send(
    new CreateTableCommand({
      TableName: tableName,
      AttributeDefinitions: [
        { AttributeName: 'idpSubject', AttributeType: 'S' },
        { AttributeName: 'matchId', AttributeType: 'S' },
        { AttributeName: 'completedAt', AttributeType: 'S' },
      ],
      KeySchema: [
        { AttributeName: 'idpSubject', KeyType: 'HASH' },
        { AttributeName: 'matchId', KeyType: 'RANGE' },
      ],
      LocalSecondaryIndexes: [
        {
          IndexName: 'byCompletedAt',
          KeySchema: [
            { AttributeName: 'idpSubject', KeyType: 'HASH' },
            { AttributeName: 'completedAt', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'INCLUDE', NonKeyAttributes: ['summary'] },
        },
      ],
      BillingMode: 'PAY_PER_REQUEST',
    }),
  );
  return tableName;
}

/** A new empty practice history table, whichever game's, with its index, as dynamodb/init.sh creates them. */
async function createRoundTheBoardTable(): Promise<string> {
  const tableName = `round-the-board-history-${crypto.randomUUID()}`;
  await client.send(
    new CreateTableCommand({
      TableName: tableName,
      AttributeDefinitions: [
        { AttributeName: 'idpSubject', AttributeType: 'S' },
        { AttributeName: 'gameId', AttributeType: 'S' },
        { AttributeName: 'completedAt', AttributeType: 'S' },
      ],
      KeySchema: [
        { AttributeName: 'idpSubject', KeyType: 'HASH' },
        { AttributeName: 'gameId', KeyType: 'RANGE' },
      ],
      LocalSecondaryIndexes: [
        {
          IndexName: 'byCompletedAt',
          KeySchema: [
            { AttributeName: 'idpSubject', KeyType: 'HASH' },
            { AttributeName: 'completedAt', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'ALL' },
        },
      ],
      BillingMode: 'PAY_PER_REQUEST',
    }),
  );
  return tableName;
}

async function historyItems(tableName: string, subject: string): Promise<Record<string, unknown>[]> {
  const { Items = [] } = await client.send(
    new QueryCommand({
      TableName: tableName,
      KeyConditionExpression: 'idpSubject = :subject',
      ExpressionAttributeValues: { ':subject': subject },
      ConsistentRead: true,
    }),
  );
  return Items;
}

/** Shaped like the item match-engine creates on first sign-in (PUT /user/me). */
async function putRegisteredUser(
  tableName: string,
  subject: string,
  extra: Record<string, unknown> = { version: 1 },
): Promise<void> {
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

async function rawItem(tableName: string, subject: string): Promise<Record<string, unknown> | undefined> {
  const { Item } = await client.send(
    new GetCommand({ TableName: tableName, Key: { idpSubject: subject }, ConsistentRead: true }),
  );
  return Item;
}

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
  firstNineScore: 4200,
  firstNineDartsThrown: 270,
  dartsAtDouble: 40,
  doublesHit: 15,
};

userRepositoryContract('DynamoDB', async () => {
  const tableName = await createUsersTable();
  return {
    repository: new DynamoDbUserRepository(client, tableName),
    // Left-out fields are left out of the item (the document client rejects undefined values).
    seed: (user) => {
      const present = Object.entries(user).filter(([, value]) => value !== undefined);
      return putRegisteredUser(tableName, user.idpSubject, Object.fromEntries(present));
    },
  };
});

describe('DynamoDbUserRepository', () => {
  let tableName: string;
  let repository: DynamoDbUserRepository;

  beforeEach(async () => {
    tableName = await createUsersTable();
    repository = new DynamoDbUserRepository(client, tableName);
  });

  it('saving stats keeps every other attribute and bumps the version', async () => {
    await putRegisteredUser(tableName, 'player-1');

    const user = await repository.findById('player-1');
    expect(user).toEqual({
      idpSubject: 'player-1',
      lifetimeStats: undefined,
      version: 1,
      lastAppliedMatchId: undefined,
    });
    const stats = { ...EMPTY_LIFETIME_STATS, gamesPlayed: 1 };
    await repository.saveLifetimeStats('player-1', stats, user!.version, 'match-1');

    expect(await rawItem(tableName, 'player-1')).toEqual({
      idpSubject: 'player-1',
      email: 'player@example.com',
      name: 'Player One',
      location: 'Leeds',
      roles: ['ROLE_USER'],
      lifetimeStats: { ...EMPTY_LIFETIME_STATS, gamesPlayed: 1 },
      version: 2,
      lastAppliedMatchId: 'match-1',
    });
  });

  it('writes exactly the stats fields', async () => {
    await putRegisteredUser(tableName, 'player-1');
    const withExtra = { ...FULL_STATS, notAStat: 42 } as LifetimeStats;

    await repository.saveLifetimeStats('player-1', withExtra, 1, 'match-1');

    const stored = (await rawItem(tableName, 'player-1'))?.lifetimeStats as Record<string, unknown>;
    expect(Object.keys(stored).sort()).toEqual(Object.keys(EMPTY_LIFETIME_STATS).sort());
  });

  it("a profile edit between the read and the write doesn't conflict, and both changes survive", async () => {
    await putRegisteredUser(tableName, 'player-1');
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

    await repository.saveLifetimeStats('player-1', FULL_STATS, readVersion, 'match-1');

    expect(await rawItem(tableName, 'player-1')).toMatchObject({
      name: 'Renamed',
      location: 'York',
      lifetimeStats: FULL_STATS,
      version: 2,
    });
  });

  it('an error other than a failed condition is passed on as it is, not as a version conflict', async () => {
    const noTable = new DynamoDbUserRepository(client, `missing-${crypto.randomUUID()}`);

    const error = await noTable.saveLifetimeStats('player-1', FULL_STATS, 1, 'match-1').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(VersionConflictError);
    expect((error as Error).name).toBe('ResourceNotFoundException');
  });

  it('missing stats fields read as 0', async () => {
    await putRegisteredUser(tableName, 'player-1', {
      version: 3,
      lifetimeStats: { gamesPlayed: 4, highestCheckout: 80 },
    });

    expect((await repository.findById('player-1'))?.lifetimeStats).toEqual({
      ...EMPTY_LIFETIME_STATS,
      gamesPlayed: 4,
      highestCheckout: 80,
    });
  });
});

/*
 * The Lambda handler wired to the real repository: an SQS event in, the stored user items out. The unit tests cover
 * each layer with the others replaced; these check they fit together.
 */
describe('handler with DynamoDB', () => {
  /** The REMOTE match the producer contract fixture describes: initiator-sub wins 2-1 against challenged-sub. */
  const PRODUCER_MESSAGE = readFileSync(new URL('./fixtures/producer-message.json', import.meta.url), 'utf8');
  const context = { awsRequestId: 'test-request', functionName: 'match-completion' } as Context;
  const SENT = String(Date.parse('2026-12-10T18:30:00.000Z'));

  let tableName: string;
  let repository: DynamoDbUserRepository;
  let historyTableName: string;
  let history: DynamoDbMatchHistoryRepository;

  beforeEach(async () => {
    tableName = await createUsersTable();
    repository = new DynamoDbUserRepository(client, tableName);
    historyTableName = await createMatchHistoryTable();
    history = new DynamoDbMatchHistoryRepository(client, historyTableName);
    await putRegisteredUser(tableName, 'initiator-sub');
    await putRegisteredUser(tableName, 'challenged-sub');
  });

  function event(...bodies: string[]): SQSEvent {
    return {
      Records: bodies.map((body, index) => ({
        messageId: `message-${index + 1}`,
        receiptHandle: `receipt-${index + 1}`,
        body,
        attributes: {
          ApproximateReceiveCount: '1',
          SentTimestamp: SENT,
          SenderId: 'local',
          ApproximateFirstReceiveTimestamp: '0',
          MessageGroupId: 'match-completion',
          MessageDeduplicationId: `dedup-${index + 1}`,
          SequenceNumber: String(index + 1),
        },
        messageAttributes: {},
        md5OfBody: '',
        eventSource: 'aws:sqs',
        eventSourceARN: 'arn:aws:sqs:eu-west-2:000000000000:match-completion-queue.fifo',
        awsRegion: 'eu-west-2',
      })),
    };
  }

  function withMatchId(matchId: string): string {
    return JSON.stringify({ ...JSON.parse(PRODUCER_MESSAGE), matchId });
  }

  const failedIds = (response: { batchItemFailures: { itemIdentifier: string }[] }) =>
    response.batchItemFailures.map((failure) => failure.itemIdentifier);

  it('a REMOTE match message updates both players and leaves their other attributes alone', async () => {
    const response = await createHandler(repository, history)(event(PRODUCER_MESSAGE), context);

    expect(failedIds(response)).toEqual([]);
    expect(await rawItem(tableName, 'initiator-sub')).toEqual({
      idpSubject: 'initiator-sub',
      email: 'player@example.com',
      name: 'Player One',
      location: 'Leeds',
      roles: ['ROLE_USER'],
      version: 2,
      lastAppliedMatchId: 'match-123',
      lifetimeStats: {
        gamesPlayed: 1,
        gamesWon: 1,
        highestCheckout: 120,
        bestLeg: 15,
        oneHundredPlusScores: 3,
        oneHundredFortyPlusScores: 2,
        oneHundredEightyScores: 1,
        numberOfDartsThrown: 45,
        totalScore: 1503,
        firstNineScore: 810,
        firstNineDartsThrown: 27,
        dartsAtDouble: 6,
        doublesHit: 2,
      },
    });
    expect(await rawItem(tableName, 'challenged-sub')).toMatchObject({
      version: 2,
      lastAppliedMatchId: 'match-123',
      lifetimeStats: {
        gamesPlayed: 1,
        gamesWon: 0,
        highestCheckout: 80,
        bestLeg: 18,
        oneHundredPlusScores: 4,
        oneHundredFortyPlusScores: 1,
        oneHundredEightyScores: 0,
        numberOfDartsThrown: 48,
        totalScore: 1300,
        firstNineScore: 702,
        firstNineDartsThrown: 27,
        dartsAtDouble: 4,
        doublesHit: 1,
      },
    });
  });

  it('a redelivered message is not counted twice', async () => {
    const handler = createHandler(repository, history);

    await handler(event(PRODUCER_MESSAGE), context);
    const response = await handler(event(PRODUCER_MESSAGE), context);

    expect(failedIds(response)).toEqual([]);
    for (const subject of ['initiator-sub', 'challenged-sub']) {
      expect(await rawItem(tableName, subject)).toMatchObject({ version: 2, lifetimeStats: { gamesPlayed: 1 } });
    }
  });

  it("when the challenged player's save fails, the redelivery finishes the match, counting it once", async () => {
    // The real repository, except the challenged player's first save fails as if DynamoDB were unavailable.
    let failChallenged = true;
    const flaky: UserRepository = {
      findById: (subject) => repository.findById(subject),
      saveLifetimeStats: async (subject, stats, readVersion, matchId) => {
        if (subject === 'challenged-sub' && failChallenged) {
          failChallenged = false;
          throw new Error('dynamodb unavailable');
        }
        return repository.saveLifetimeStats(subject, stats, readVersion, matchId);
      },
    };
    const handler = createHandler(flaky, history);

    expect(failedIds(await handler(event(PRODUCER_MESSAGE), context))).toEqual(['message-1']);
    expect(await rawItem(tableName, 'initiator-sub')).toMatchObject({ lifetimeStats: { gamesPlayed: 1 } });
    expect((await rawItem(tableName, 'challenged-sub'))?.lifetimeStats).toBeUndefined();

    expect(failedIds(await handler(event(PRODUCER_MESSAGE), context))).toEqual([]);

    expect(await rawItem(tableName, 'initiator-sub')).toMatchObject({ version: 2, lifetimeStats: { gamesPlayed: 1 } });
    expect(await rawItem(tableName, 'challenged-sub')).toMatchObject({ version: 2, lifetimeStats: { gamesPlayed: 1 } });
  });

  it('a FIFO batch applies the records before a bad one and leaves the rest for retry', async () => {
    const response = await createHandler(repository, history)(
      event(withMatchId('match-1'), 'not json', withMatchId('match-3')),
      context,
    );

    expect(failedIds(response)).toEqual(['message-2', 'message-3']);
    expect(await rawItem(tableName, 'initiator-sub')).toMatchObject({
      lastAppliedMatchId: 'match-1',
      lifetimeStats: { gamesPlayed: 1 },
    });
  });

  it("keeps the match in the initiator's history, once, however often it arrives", async () => {
    const handler = createHandler(repository, history);

    await handler(event(PRODUCER_MESSAGE), context);
    const response = await handler(event(PRODUCER_MESSAGE), context);

    expect(failedIds(response)).toEqual([]);
    const expected = toHistoryItem(MatchStateSchema.parse(JSON.parse(PRODUCER_MESSAGE)), '2026-12-10T18:30:00.000Z');
    expect(await historyItems(historyTableName, 'initiator-sub')).toEqual([expected]);
    expect(await historyItems(historyTableName, 'challenged-sub')).toEqual([]);
  });
});

describe('DynamoDbMatchHistoryRepository', () => {
  const PRODUCER_MESSAGE = readFileSync(new URL('./fixtures/producer-message.json', import.meta.url), 'utf8');
  const item = (completedAt: string) => toHistoryItem(MatchStateSchema.parse(JSON.parse(PRODUCER_MESSAGE)), completedAt)!;

  it('stores an item, and leaves it as it was when the same match is saved again', async () => {
    const tableName = await createMatchHistoryTable();
    const repository = new DynamoDbMatchHistoryRepository(client, tableName);

    expect(await repository.save(item('2026-12-10T18:30:00.000Z'))).toBe(true);
    expect(await repository.save(item('2026-12-10T18:40:00.000Z'))).toBe(false);

    expect(await historyItems(tableName, 'initiator-sub')).toEqual([item('2026-12-10T18:30:00.000Z')]);
  });

  it('fails on any other error, such as a missing table', async () => {
    const repository = new DynamoDbMatchHistoryRepository(client, 'no-such-table');

    await expect(repository.save(item('2026-12-10T18:30:00.000Z'))).rejects.toThrow();
  });
});

describe('practice games with DynamoDB', () => {
  const MESSAGE = readFileSync(new URL('./fixtures/round-the-board-message.json', import.meta.url), 'utf8');
  const SENT = '2026-12-10T18:30:00.000Z';
  const roundContext = { awsRequestId: 'test-request', functionName: 'round-the-board-completion' } as Context;

  function roundEvent(body: string, messageId: string, sent: string): SQSEvent {
    return {
      Records: [
        {
          messageId,
          receiptHandle: `receipt-${messageId}`,
          body,
          attributes: {
            ApproximateReceiveCount: '1',
            SentTimestamp: String(Date.parse(sent)),
            SenderId: 'local',
            ApproximateFirstReceiveTimestamp: '0',
            MessageGroupId: 'player-sub',
            MessageDeduplicationId: messageId,
            SequenceNumber: '1',
          },
          messageAttributes: {},
          md5OfBody: '',
          eventSource: 'aws:sqs',
          eventSourceARN: 'arn:aws:sqs:eu-west-2:000000000000:round-the-board-complete.fifo',
          awsRegion: 'eu-west-2',
        },
      ],
    };
  }

  it("keeps the game in the player's history, once, however often it arrives, listed by completedAt", async () => {
    const tableName = await createRoundTheBoardTable();
    const handler = createPracticeHandler({
      roundTheBoard: new DynamoDbRoundTheBoardRepository(client, tableName),
      bobs27: new DynamoDbBobs27Repository(client, 'unused'),
      finish121: new DynamoDbFinish121Repository(client, 'unused'),
      cricket: new DynamoDbCricketRepository(client, 'unused'),
    });
    const later = JSON.stringify({ ...JSON.parse(MESSAGE), gameId: '5a1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e' });

    await handler(roundEvent(MESSAGE, 'message-1', SENT), roundContext);
    await handler(roundEvent(later, 'message-2', '2026-12-10T19:00:00.000Z'), roundContext);
    const repeat = await handler(roundEvent(MESSAGE, 'message-3', '2026-12-10T19:30:00.000Z'), roundContext);

    expect(repeat.batchItemFailures).toEqual([]);
    const { Items = [] } = await client.send(
      new QueryCommand({
        TableName: tableName,
        IndexName: 'byCompletedAt',
        KeyConditionExpression: 'idpSubject = :subject',
        ExpressionAttributeValues: { ':subject': 'player-sub' },
        ScanIndexForward: false,
      }),
    );
    expect(Items).toEqual([
      expect.objectContaining({ gameId: '5a1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e', completedAt: '2026-12-10T19:00:00.000Z' }),
      {
        idpSubject: 'player-sub',
        gameId: '3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c',
        completedAt: SENT,
        totalDarts: 81,
        dartsPerDouble: JSON.parse(MESSAGE).dartsPerDouble,
        version: 1,
      },
    ]);
  });

  it("keeps the player's personal best beside their games, only ever lower, and out of the index", async () => {
    const tableName = await createRoundTheBoardTable();
    const repository = new DynamoDbRoundTheBoardRepository(client, tableName);
    const best = async () =>
      (
        await client.send(
          new GetCommand({ TableName: tableName, Key: { idpSubject: 'player-sub', gameId: '#best' }, ConsistentRead: true }),
        )
      ).Item;

    expect(await repository.recordBest('player-sub', 81)).toBe(true);
    expect(await repository.recordBest('player-sub', 90)).toBe(false);
    expect(await repository.recordBest('player-sub', 81)).toBe(false);
    expect(await best()).toEqual({ idpSubject: 'player-sub', gameId: '#best', bestTotalDarts: 81 });
    expect(await repository.recordBest('player-sub', 64)).toBe(true);
    expect(await best()).toEqual({ idpSubject: 'player-sub', gameId: '#best', bestTotalDarts: 64 });

    // The handler, through to the same item, and the history list (the index) still has only games.
    const handler = createPracticeHandler({
      roundTheBoard: repository,
      bobs27: new DynamoDbBobs27Repository(client, 'unused'),
      finish121: new DynamoDbFinish121Repository(client, 'unused'),
      cricket: new DynamoDbCricketRepository(client, 'unused'),
    });
    await handler(roundEvent(MESSAGE, 'message-1', SENT), roundContext);
    expect((await best())?.bestTotalDarts).toBe(64);
    const { Items = [] } = await client.send(
      new QueryCommand({
        TableName: tableName,
        IndexName: 'byCompletedAt',
        KeyConditionExpression: 'idpSubject = :subject',
        ExpressionAttributeValues: { ':subject': 'player-sub' },
      }),
    );
    expect(Items.map((item) => item.gameId)).toEqual(['3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c']);
  });

  it('the repository fails on any other error, such as a missing table', async () => {
    const repository = new DynamoDbRoundTheBoardRepository(client, 'no-such-table');
    const message = JSON.parse(MESSAGE);

    await expect(
      repository.save({ ...message, completedAt: SENT, totalDarts: 81, version: 1 }),
    ).rejects.toThrow();
    await expect(repository.recordBest('player-sub', 81)).rejects.toThrow();
  });

  it("keeps a Bob's 27 game once, in its own table, with the player's highest score beside it", async () => {
    const bobs27 = readFileSync(new URL('./fixtures/bobs-27-message.json', import.meta.url), 'utf8');
    const tableName = await createRoundTheBoardTable();
    const repository = new DynamoDbBobs27Repository(client, tableName);
    const handler = createPracticeHandler({
      roundTheBoard: new DynamoDbRoundTheBoardRepository(client, 'unused'),
      bobs27: repository,
      finish121: new DynamoDbFinish121Repository(client, 'unused'),
      cricket: new DynamoDbCricketRepository(client, 'unused'),
    });

    await handler(roundEvent(bobs27, 'message-1', SENT), roundContext);
    const repeat = await handler(roundEvent(bobs27, 'message-2', '2026-12-10T19:30:00.000Z'), roundContext);

    expect(repeat.batchItemFailures).toEqual([]);
    expect(await repository.recordBest('player-sub', 99)).toBe(false);
    expect(await repository.recordBest('player-sub', 113)).toBe(false);
    const { gameId, hitsPerDouble } = JSON.parse(bobs27);
    const game = { idpSubject: 'player-sub', gameId, completedAt: SENT, score: 113, hitsPerDouble, version: 1 };
    expect(await historyItems(tableName, 'player-sub')).toEqual([
      { idpSubject: 'player-sub', gameId: '#best', bestScore: 113 },
      game,
    ]);
    expect(await repository.recordBest('player-sub', 115)).toBe(true);
  });

  it("keeps a 121 Finish game once, in its own table, with the player's best checkout beside it", async () => {
    const finish121 = readFileSync(new URL('./fixtures/finish-121-message.json', import.meta.url), 'utf8');
    const tableName = await createRoundTheBoardTable();
    const repository = new DynamoDbFinish121Repository(client, tableName);
    const handler = createPracticeHandler({
      roundTheBoard: new DynamoDbRoundTheBoardRepository(client, 'unused'),
      bobs27: new DynamoDbBobs27Repository(client, 'unused'),
      finish121: repository,
      cricket: new DynamoDbCricketRepository(client, 'unused'),
    });

    await handler(roundEvent(finish121, 'message-1', SENT), roundContext);
    const repeat = await handler(roundEvent(finish121, 'message-2', '2026-12-10T19:30:00.000Z'), roundContext);

    expect(repeat.batchItemFailures).toEqual([]);
    const { gameId, attempts } = JSON.parse(finish121);
    const best = { idpSubject: 'player-sub', gameId: '#best', bestCheckout: 125, bestAttempts: 10 };
    expect(await historyItems(tableName, 'player-sub')).toEqual([
      best,
      {
        idpSubject: 'player-sub',
        gameId,
        completedAt: SENT,
        highestCheckout: 125,
        attemptsToHighest: 10,
        attempts,
        version: 1,
      },
    ]);

    // Lower, however few attempts; the same in as many, or more; then the two that beat it.
    expect(await repository.recordBest('player-sub', { checkout: 124, attempts: 1 })).toBe(false);
    expect(await repository.recordBest('player-sub', { checkout: 125, attempts: 10 })).toBe(false);
    expect(await repository.recordBest('player-sub', { checkout: 125, attempts: 11 })).toBe(false);
    expect((await historyItems(tableName, 'player-sub'))[0]).toEqual(best);
    expect(await repository.recordBest('player-sub', { checkout: 125, attempts: 9 })).toBe(true);
    expect(await repository.recordBest('player-sub', { checkout: 130, attempts: 40 })).toBe(true);
    expect((await historyItems(tableName, 'player-sub'))[0]).toMatchObject({ bestCheckout: 130, bestAttempts: 40 });
  });
  it("keeps a Cricket game once, in its own table, with the player's best MPR beside it", async () => {
    const cricket = readFileSync(new URL('./fixtures/cricket-message.json', import.meta.url), 'utf8');
    const tableName = await createRoundTheBoardTable();
    const repository = new DynamoDbCricketRepository(client, tableName);
    const handler = createPracticeHandler({
      roundTheBoard: new DynamoDbRoundTheBoardRepository(client, 'unused'),
      bobs27: new DynamoDbBobs27Repository(client, 'unused'),
      finish121: new DynamoDbFinish121Repository(client, 'unused'),
      cricket: repository,
    });

    await handler(roundEvent(cricket, 'message-1', SENT), roundContext);
    const repeat = await handler(roundEvent(cricket, 'message-2', '2026-12-10T19:30:00.000Z'), roundContext);

    expect(repeat.batchItemFailures).toEqual([]);
    const { gameId, visits } = JSON.parse(cricket);
    const best = { idpSubject: 'player-sub', gameId: '#best', bestMprHundredths: 440 };
    expect(await historyItems(tableName, 'player-sub')).toEqual([
      best,
      {
        idpSubject: 'player-sub',
        gameId,
        completedAt: SENT,
        botLevel: 3,
        firstThrower: 'player',
        won: true,
        darts: 15,
        marks: 22,
        points: 20,
        botPoints: 17,
        visits,
        version: 1,
      },
    ]);

    // Lower, or the same; then higher.
    expect(await repository.recordBest('player-sub', 439)).toBe(false);
    expect(await repository.recordBest('player-sub', 440)).toBe(false);
    expect((await historyItems(tableName, 'player-sub'))[0]).toEqual(best);
    expect(await repository.recordBest('player-sub', 441)).toBe(true);
    expect((await historyItems(tableName, 'player-sub'))[0]).toMatchObject({ bestMprHundredths: 441 });
  });
});
