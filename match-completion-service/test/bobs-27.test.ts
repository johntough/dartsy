import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  type Bobs27Message,
  Bobs27MessageSchema,
  finalScore,
  isBobs27Message,
  persistBobs27,
  putBobs27Input,
  toBobs27Item,
  updateBestScoreInput,
} from '../src/bobs-27';
import { logger } from '../src/config';
import { FakeBobs27Repository } from './support/fake-bobs-27-repository';

/** match-engine's message (test/fixtures/bobs-27-message.json), as JSON: a game that ends on 113. */
function producerJson(): Record<string, any> {
  return JSON.parse(readFileSync(new URL('./fixtures/bobs-27-message.json', import.meta.url), 'utf8'));
}

const producerMessage = (): Bobs27Message => Bobs27MessageSchema.parse(producerJson());

const COMPLETED = '2026-12-20T18:30:00.000Z';
const BUST = [0, 0, 0, 0, 0];

describe('finalScore', () => {
  it.each<[string, number[], number]>([
    ['every dart hitting', Array(21).fill(3), 1437],
    ['one hit at every target', Array(21).fill(1), 497],
    ['everything missed: a bust at double 5', BUST, -3],
    ['a miss at the bullseye', [...Array(20).fill(1), 0], 397],
    ['a bust at the bullseye', [...Array(14).fill(1), ...Array(7).fill(0)], -23],
  ])('%s', (_, hits, score) => {
    expect(finalScore(hits)).toBe(score);
  });

  it.each<[string, number[]]>([
    ['nothing thrown', []],
    ['stopped after double 4, on 7', [0, 0, 0, 0]],
    ['stopped before the bullseye', Array(20).fill(1)],
    ['carried on after a bust', [...BUST, 3]],
  ])('is null for a game that is not finished: %s', (_, hits) => {
    expect(finalScore(hits)).toBeNull();
  });
});

describe('Bobs27MessageSchema', () => {
  it('reads the message match-engine sends', () => {
    expect(producerMessage()).toEqual(producerJson());
  });

  it('drops unknown keys', () => {
    expect(Bobs27MessageSchema.parse({ ...producerJson(), extra: true })).not.toHaveProperty('extra');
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
    ['an empty subject', (json) => (json.idpSubject = '')],
    ['no subject', (json) => delete json.idpSubject],
    ['another game', (json) => (json.game = 'roundTheBoard')],
  ])('rejects %s', (_, change) => {
    const json = producerJson();
    change(json);

    expect(Bobs27MessageSchema.safeParse(json).success).toBe(false);
  });
});

describe('isBobs27Message', () => {
  it("is a message marked as Bob's 27, readable or not", () => {
    expect(isBobs27Message(producerJson())).toBe(true);
    expect(isBobs27Message({ game: 'bobs27' })).toBe(true);
  });

  it.each([[{ gameId: 'x', dartsPerDouble: [] }], [{ game: 'other' }], [null], ['bobs27']])('is not %j', (body) => {
    expect(isBobs27Message(body)).toBe(false);
  });
});

describe('the writes', () => {
  const item = toBobs27Item(producerMessage(), COMPLETED);

  it("stores the player's game, when it was completed, its score and the hits in each round", () => {
    expect(item).toEqual({
      idpSubject: 'player-sub',
      gameId: '7c1d9e2f-3a4b-4c5d-8e6f-0a1b2c3d4e5f',
      completedAt: COMPLETED,
      score: 113,
      hitsPerDouble: producerJson().hitsPerDouble,
      version: 1,
    });
  });

  it('puts the item only if the player does not have the game yet', () => {
    expect(putBobs27Input('bobs-27-history', item)).toEqual({
      TableName: 'bobs-27-history',
      Item: item,
      ConditionExpression: 'attribute_not_exists(#gameId)',
      ExpressionAttributeNames: { '#gameId': 'gameId' },
    });
  });

  it("raises the player's best item to the game's score, only if it has none or a lower one", () => {
    expect(updateBestScoreInput('bobs-27-history', 'player-sub', 187)).toEqual({
      TableName: 'bobs-27-history',
      Key: { idpSubject: 'player-sub', gameId: '#best' },
      UpdateExpression: 'SET #best = :score',
      ConditionExpression: 'attribute_not_exists(#best) OR #best < :score',
      ExpressionAttributeNames: { '#best': 'bestScore' },
      ExpressionAttributeValues: { ':score': 187 },
    });
  });
});

describe('persistBobs27', () => {
  const game = (digit: number, hitsPerDouble: number[], idpSubject = 'player-sub'): Bobs27Message => ({
    game: 'bobs27',
    idpSubject,
    gameId: `${digit}f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c`,
    hitsPerDouble,
  });

  it('keeps the game once, however often it arrives, with when it first arrived', async () => {
    const repository = new FakeBobs27Repository();
    const info = vi.spyOn(logger, 'info');

    await persistBobs27(producerMessage(), COMPLETED, repository);
    await persistBobs27(producerMessage(), '2026-12-20T18:40:00.000Z', repository);

    expect(repository.items).toEqual([toBobs27Item(producerMessage(), COMPLETED)]);
    expect(info.mock.calls.map(([, detail]) => (detail as { event?: string }).event)).toEqual([
      'bobs_27_completed',
      'bobs_27_personal_best',
      undefined,
    ]);
    info.mockRestore();
  });

  it("keeps the player's personal best: the highest score, only ever higher, and each player's own", async () => {
    const repository = new FakeBobs27Repository();

    await persistBobs27(game(1, Array(21).fill(1)), COMPLETED, repository);
    expect(repository.best.get('player-sub')).toBe(497);
    await persistBobs27(game(2, Array(21).fill(2)), COMPLETED, repository);
    expect(repository.best.get('player-sub')).toBe(967);
    await persistBobs27(game(3, Array(21).fill(1)), COMPLETED, repository);
    await persistBobs27(game(4, Array(21).fill(3), 'other-sub'), COMPLETED, repository);
    expect(repository.best).toEqual(new Map([['player-sub', 967], ['other-sub', 1437]]));
  });

  it('keeps a bust, but never as a personal best', async () => {
    const repository = new FakeBobs27Repository();

    await persistBobs27(game(1, BUST), COMPLETED, repository);

    expect(repository.items.map((item) => item.score)).toEqual([-3]);
    expect(repository.best.size).toBe(0);
  });

  it('records the best even for a game already stored: a retry after the best failed to save', async () => {
    const repository = new FakeBobs27Repository();
    vi.spyOn(repository, 'recordBest').mockRejectedValueOnce(new Error('throttled'));

    await expect(persistBobs27(producerMessage(), COMPLETED, repository)).rejects.toThrow('throttled');
    await persistBobs27(producerMessage(), COMPLETED, repository);

    expect(repository.best.get('player-sub')).toBe(113);
  });
});
