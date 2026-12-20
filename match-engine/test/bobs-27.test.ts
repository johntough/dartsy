import { describe, expect, it } from 'vitest';
import { Bobs27RequestSchema, Bobs27Service, isFinishedGame } from '../src/bobs-27';
import { FakeRoundTheBoardPublisher } from './fakes';

/** A game that ends on 113. */
const GAME = {
  gameId: '7c1d9e2f-3a4b-4c5d-8e6f-0a1b2c3d4e5f',
  hitsPerDouble: [1, 0, 2, 0, 1, 0, 3, 1, 0, 1, 0, 0, 2, 1, 0, 1, 0, 2, 0, 1, 0],
};

const BUST = [0, 0, 0, 0, 0];

describe('isFinishedGame', () => {
  it.each<[string, number[]]>([
    ['every dart hitting', Array(21).fill(3)],
    ['a bust at double 5, after missing everything', BUST],
    ['a bust at the bullseye', [...Array(14).fill(1), ...Array(7).fill(0)]],
    ['a bust after one hit, on -1', [0, 0, 0, 1, 0, 0, 0]],
  ])('is %s', (_, hits) => {
    expect(isFinishedGame(hits)).toBe(true);
  });

  it.each<[string, number[]]>([
    ['nothing thrown', []],
    ['stopped after double 4, on 7', [0, 0, 0, 0]],
    ['stopped before the bullseye', Array(20).fill(1)],
    ['carried on after a bust', [...BUST, 3]],
  ])('is not %s', (_, hits) => {
    expect(isFinishedGame(hits)).toBe(false);
  });
});

describe('Bobs27RequestSchema', () => {
  it('accepts a game, dropping anything else in the body', () => {
    expect(Bobs27RequestSchema.parse({ ...GAME, idpSubject: 'someone-else', score: 1437 })).toEqual(GAME);
  });

  it.each<[string, (json: Record<string, any>) => void]>([
    ['a game that stops early', (json) => json.hitsPerDouble.pop()],
    ['no rounds at all', (json) => (json.hitsPerDouble = [])],
    ['a 22nd round, even one that busts', (json) => (json.hitsPerDouble = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0])],
    ['rounds after a bust', (json) => (json.hitsPerDouble = [0, 0, 0, 0, 0, 3])],
    ['21 rounds with a bust among them', (json) => (json.hitsPerDouble = [0, 0, 0, 0, 0, ...Array(16).fill(3)])],
    ['four hits with three darts', (json) => (json.hitsPerDouble[0] = 4)],
    ['fewer than no hits', (json) => (json.hitsPerDouble[0] = -1)],
    ['a fraction of a hit', (json) => (json.hitsPerDouble[0] = 1.5)],
    ['a count that is not a number', (json) => (json.hitsPerDouble[0] = '1')],
    ['no hits given', (json) => delete json.hitsPerDouble],
    ['a gameId that is not a UUID', (json) => (json.gameId = 'game-1')],
    ['no gameId', (json) => delete json.gameId],
  ])('rejects %s', (_, change) => {
    const json = structuredClone(GAME) as Record<string, any>;
    change(json);

    expect(Bobs27RequestSchema.safeParse(json).success).toBe(false);
  });
});

describe('Bobs27Service', () => {
  it("publishes the game as the player's, marked as Bob's 27", async () => {
    const publisher = new FakeRoundTheBoardPublisher();

    await new Bobs27Service(publisher).complete('alice', GAME);

    expect(publisher.published).toEqual([{ game: 'bobs27', idpSubject: 'alice', ...GAME }]);
  });

  it('passes on a failed publish', async () => {
    const publisher = new FakeRoundTheBoardPublisher();
    publisher.failWith = new Error('queue unavailable');

    await expect(new Bobs27Service(publisher).complete('alice', GAME)).rejects.toThrow('queue unavailable');
  });
});
