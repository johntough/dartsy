import { describe, expect, it } from 'vitest';
import {
  DOUBLES,
  MAX_DARTS_PER_DOUBLE,
  RoundTheBoardRequestSchema,
  RoundTheBoardService,
} from '../src/round-the-board';
import { FakeRoundTheBoardPublisher } from './fakes';

const GAME = {
  gameId: '3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c',
  dartsPerDouble: [3, 1, 5, 2, 4, 6, 1, 2, 8, 3, 2, 7, 1, 4, 3, 9, 2, 5, 3, 10],
};

describe('RoundTheBoardRequestSchema', () => {
  it('is 20 doubles, at most 100 darts at each', () => {
    expect(DOUBLES).toBe(20);
    expect(MAX_DARTS_PER_DOUBLE).toBe(100);
  });

  it('accepts a game, dropping anything else in the body', () => {
    expect(RoundTheBoardRequestSchema.parse({ ...GAME, idpSubject: 'someone-else' })).toEqual(GAME);
  });

  it('accepts a perfect game, and the most darts allowed at every double', () => {
    expect(RoundTheBoardRequestSchema.safeParse({ ...GAME, dartsPerDouble: Array(20).fill(1) }).success).toBe(true);
    expect(RoundTheBoardRequestSchema.safeParse({ ...GAME, dartsPerDouble: Array(20).fill(100) }).success).toBe(true);
  });

  it.each<[string, (game: Record<string, any>) => void]>([
    ['19 doubles', (game) => game.dartsPerDouble.pop()],
    ['21 doubles', (game) => game.dartsPerDouble.push(1)],
    ['a double with no darts', (game) => (game.dartsPerDouble[4] = 0)],
    ['a double with 101 darts', (game) => (game.dartsPerDouble[19] = 101)],
    ['a fraction of a dart', (game) => (game.dartsPerDouble[0] = 1.5)],
    ['a count that is not a number', (game) => (game.dartsPerDouble[0] = '3')],
    ['no darts at all', (game) => delete game.dartsPerDouble],
    ['a gameId that is not a UUID', (game) => (game.gameId = 'game-1')],
    ['no gameId', (game) => delete game.gameId],
  ])('rejects %s', (_, change) => {
    const game = structuredClone(GAME) as Record<string, any>;
    change(game);

    expect(RoundTheBoardRequestSchema.safeParse(game).success).toBe(false);
  });
});

describe('RoundTheBoardService', () => {
  it("publishes the game as the player's", async () => {
    const publisher = new FakeRoundTheBoardPublisher();

    await new RoundTheBoardService(publisher).complete('alice', GAME);

    expect(publisher.published).toEqual([{ idpSubject: 'alice', ...GAME }]);
  });

  it('passes on a failed publish', async () => {
    const publisher = new FakeRoundTheBoardPublisher();
    publisher.failWith = new Error('queue unavailable');

    await expect(new RoundTheBoardService(publisher).complete('alice', GAME)).rejects.toThrow('queue unavailable');
  });
});
