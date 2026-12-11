import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { logger } from '../src/config';
import {
  BEST_GAME_ID,
  DOUBLES,
  MAX_DARTS_PER_DOUBLE,
  type RoundTheBoardItem,
  type RoundTheBoardMessage,
  RoundTheBoardMessageSchema,
  persistRoundTheBoard,
  putRoundTheBoardInput,
  toRoundTheBoardItem,
  updateBestInput,
} from '../src/round-the-board';
import { FakeRoundTheBoardRepository } from './support/fake-round-the-board-repository';

/** match-engine's message (test/fixtures/round-the-board-message.json), as JSON. */
function producerJson(): Record<string, any> {
  return JSON.parse(readFileSync(new URL('./fixtures/round-the-board-message.json', import.meta.url), 'utf8'));
}

function producerMessage(): RoundTheBoardMessage {
  return RoundTheBoardMessageSchema.parse(producerJson());
}

const COMPLETED = '2026-12-10T18:30:00.000Z';

describe('RoundTheBoardMessageSchema', () => {
  it('reads the message match-engine sends', () => {
    expect(producerMessage()).toEqual(producerJson());
  });

  it('is 20 doubles, at most 100 darts at each', () => {
    expect(DOUBLES).toBe(20);
    expect(MAX_DARTS_PER_DOUBLE).toBe(100);
  });

  it('accepts a perfect game, and the most darts allowed at every double', () => {
    const perfect = { ...producerJson(), dartsPerDouble: Array(20).fill(1) };
    const slowest = { ...producerJson(), dartsPerDouble: Array(20).fill(100) };

    expect(RoundTheBoardMessageSchema.safeParse(perfect).success).toBe(true);
    expect(RoundTheBoardMessageSchema.safeParse(slowest).success).toBe(true);
  });

  it('drops unknown keys', () => {
    expect(RoundTheBoardMessageSchema.parse({ ...producerJson(), extra: true })).not.toHaveProperty('extra');
  });

  it.each<[string, (json: Record<string, any>) => void]>([
    ['19 doubles', (json) => json.dartsPerDouble.pop()],
    ['21 doubles', (json) => json.dartsPerDouble.push(1)],
    ['a double with no darts', (json) => (json.dartsPerDouble[4] = 0)],
    ['a double with 101 darts', (json) => (json.dartsPerDouble[19] = 101)],
    ['a fraction of a dart', (json) => (json.dartsPerDouble[0] = 1.5)],
    ['a count that is not a number', (json) => (json.dartsPerDouble[0] = '3')],
    ['no darts at all', (json) => delete json.dartsPerDouble],
    ['a gameId that is not a UUID', (json) => (json.gameId = 'game-1')],
    ['no gameId', (json) => delete json.gameId],
    ['an empty subject', (json) => (json.idpSubject = '')],
    ['no subject', (json) => delete json.idpSubject],
  ])('rejects %s', (_, change) => {
    const json = producerJson();
    change(json);

    expect(RoundTheBoardMessageSchema.safeParse(json).success).toBe(false);
  });
});

describe('toRoundTheBoardItem', () => {
  it("is the player's game, when it was completed, its total darts and the darts at each double", () => {
    const message = producerMessage();

    expect(toRoundTheBoardItem(message, COMPLETED)).toEqual<RoundTheBoardItem>({
      idpSubject: 'player-sub',
      gameId: '3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c',
      completedAt: COMPLETED,
      totalDarts: 81,
      dartsPerDouble: message.dartsPerDouble,
      version: 1,
    });
  });

  it('totals a perfect game as 20 darts', () => {
    const message = { ...producerMessage(), dartsPerDouble: Array(20).fill(1) };

    expect(toRoundTheBoardItem(message, COMPLETED).totalDarts).toBe(20);
  });
});

describe('putRoundTheBoardInput', () => {
  it('puts the item only if the player does not have the game yet', () => {
    const item = toRoundTheBoardItem(producerMessage(), COMPLETED);

    expect(putRoundTheBoardInput('round-the-board-history', item)).toEqual({
      TableName: 'round-the-board-history',
      Item: item,
      ConditionExpression: 'attribute_not_exists(#gameId)',
      ExpressionAttributeNames: { '#gameId': 'gameId' },
    });
  });
});

describe('updateBestInput', () => {
  it("lowers the player's best item to the game's darts, only if it has none or a higher one", () => {
    expect(updateBestInput('round-the-board-history', 'player-sub', 81)).toEqual({
      TableName: 'round-the-board-history',
      Key: { idpSubject: 'player-sub', gameId: '#best' },
      UpdateExpression: 'SET #best = :darts',
      ConditionExpression: 'attribute_not_exists(#best) OR #best > :darts',
      ExpressionAttributeNames: { '#best': 'bestTotalDarts' },
      ExpressionAttributeValues: { ':darts': 81 },
    });
    expect(BEST_GAME_ID).toBe('#best');
  });
});

describe('persistRoundTheBoard', () => {
  it('keeps the game once, however often it arrives, with when it first arrived', async () => {
    const repository = new FakeRoundTheBoardRepository();
    const info = vi.spyOn(logger, 'info');

    await persistRoundTheBoard(producerMessage(), COMPLETED, repository);
    await persistRoundTheBoard(producerMessage(), '2026-12-10T18:40:00.000Z', repository);

    expect(repository.items).toEqual([toRoundTheBoardItem(producerMessage(), COMPLETED)]);
    expect(info.mock.calls.map(([text]) => text)).toEqual([
      'Round the Board game 3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c added to the history of user player-sub',
      'Round the Board game 3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c is a personal best for user player-sub',
      'Round the Board game 3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c already in the history of user player-sub; skipping',
    ]);
    info.mockRestore();
  });

  it("keeps the player's personal best: the fewest darts, only ever lower, and each player's own", async () => {
    const repository = new FakeRoundTheBoardRepository();
    const game = (gameId: string, dartsAtD20: number, idpSubject = 'player-sub') => ({
      idpSubject,
      gameId,
      dartsPerDouble: [...Array(19).fill(1), dartsAtD20],
    });

    await persistRoundTheBoard(game('1f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c', 11), COMPLETED, repository);
    expect(repository.best.get('player-sub')).toBe(30);
    await persistRoundTheBoard(game('2f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c', 6), COMPLETED, repository);
    expect(repository.best.get('player-sub')).toBe(25);
    await persistRoundTheBoard(game('3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c', 21), COMPLETED, repository);
    await persistRoundTheBoard(game('4f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c', 6), COMPLETED, repository);
    expect(repository.best.get('player-sub')).toBe(25);
    await persistRoundTheBoard(game('5f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c', 50, 'other-sub'), COMPLETED, repository);
    expect(repository.best).toEqual(new Map([['player-sub', 25], ['other-sub', 69]]));
  });

  it('records the best even for a game already stored: a retry after the best failed to save', async () => {
    const repository = new FakeRoundTheBoardRepository();
    vi.spyOn(repository, 'recordBest').mockRejectedValueOnce(new Error('throttled'));

    await expect(persistRoundTheBoard(producerMessage(), COMPLETED, repository)).rejects.toThrow('throttled');
    expect(repository.best.size).toBe(0);
    await persistRoundTheBoard(producerMessage(), COMPLETED, repository);

    expect(repository.best.get('player-sub')).toBe(81);
  });

  it('passes on a failed save, so the message is retried', async () => {
    const repository = { save: vi.fn().mockRejectedValue(new Error('dynamodb unavailable')), recordBest: vi.fn() };

    await expect(persistRoundTheBoard(producerMessage(), COMPLETED, repository)).rejects.toThrow('dynamodb unavailable');
  });
});
