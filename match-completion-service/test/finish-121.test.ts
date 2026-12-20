import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { logger } from '../src/config';
import {
  type Finish121Message,
  Finish121MessageSchema,
  isFinish121Message,
  persistFinish121,
  putFinish121Input,
  readGame,
  toFinish121Item,
  updateBestCheckoutInput,
} from '../src/finish-121';
import { FakeFinish121Repository } from './support/fake-finish-121-repository';

/** match-engine's message (test/fixtures/finish-121-message.json), as JSON: the spec's example, 125 in 10 attempts. */
function producerJson(): Record<string, any> {
  return JSON.parse(readFileSync(new URL('./fixtures/finish-121-message.json', import.meta.url), 'utf8'));
}

const producerMessage = (): Finish121Message => Finish121MessageSchema.parse(producerJson());

const COMPLETED = '2026-12-20T18:30:00.000Z';
const EXAMPLE: number[] = producerJson().attempts;

describe('readGame', () => {
  it.each<[string, number[], { checkout: number; attempts: number } | null]>([
    ["the spec's example", EXAMPLE, { checkout: 125, attempts: 10 }],
    ['nothing checked out', [0, 0, 0], null],
    ['121 at the first attempt', [9, 0], { checkout: 121, attempts: 1 }],
    ['the same checkout twice: the first counts', [0, 6, 0, 6], { checkout: 121, attempts: 2 }],
    ['every target, to 170', Array(50).fill(6), { checkout: 170, attempts: 50 }],
  ])('finds the highest checkout and the attempts to it: %s', (_, attempts, highest) => {
    expect(readGame(attempts)).toEqual({ possible: true, highest });
  });

  it.each<[string, number[]]>([
    ['one miss', [0]],
    ['stopping anywhere, as the player can finish early', EXAMPLE],
    ['170 checked out, to end it', Array(50).fill(6)],
    ['170 checked out with three darts', [...Array(49).fill(9), 3]],
    ['three darts at 160, its base once checked out, after two misses', [...Array(40).fill(6), 0, 0, 3]],
    ['three darts at 164, its base once checked out with three, after two misses', [...Array(43).fill(6), 3, 0, 0, 3]],
    ['three darts at 161, three misses below 164: 163 checked out within 6 is no base', [...Array(43).fill(6), 0, 0, 0, 3]],
    ['three darts at 158, after a miss at 159', [...Array(38).fill(6), 0, 3]],
  ])('allows %s', (_, attempts) => {
    expect(readGame(attempts).possible).toBe(true);
  });

  it.each<[string, number[]]>([
    ['another attempt after 170', [...Array(50).fill(6), 0]],
    ...[159, 162, 163, 165, 166, 168, 169].map((target): [string, number[]] => [
      `three darts at ${target}`,
      [...Array(target - 121).fill(6), 3],
    ]),
    ['three darts at 159, after a miss at 121, the lowest base', [0, ...Array(38).fill(6), 3]],
  ])('refuses %s', (_, attempts) => {
    expect(readGame(attempts)).toEqual({ possible: false, highest: null });
  });
});

describe('Finish121MessageSchema', () => {
  it('reads the message match-engine sends', () => {
    expect(producerMessage()).toEqual(producerJson());
  });

  it('drops unknown keys, and takes as many as 500 attempts', () => {
    expect(Finish121MessageSchema.parse({ ...producerJson(), extra: true })).not.toHaveProperty('extra');
    expect(Finish121MessageSchema.safeParse({ ...producerJson(), attempts: Array(500).fill(0) }).success).toBe(true);
  });

  it.each<[string, (json: Record<string, any>) => void]>([
    ['no attempts', (json) => (json.attempts = [])],
    ['501 attempts', (json) => (json.attempts = Array(501).fill(0))],
    ['an impossible game', (json) => (json.attempts = [...Array(50).fill(6), 0])],
    ['a number of darts that is not a visit', (json) => (json.attempts[0] = 4)],
    ['more than nine darts', (json) => (json.attempts[0] = 12)],
    ['an attempt that is not a number', (json) => (json.attempts[0] = '3')],
    ['no attempts given', (json) => delete json.attempts],
    ['a gameId that is not a UUID', (json) => (json.gameId = 'game-1')],
    ['no gameId', (json) => delete json.gameId],
    ['an empty subject', (json) => (json.idpSubject = '')],
    ['no subject', (json) => delete json.idpSubject],
    ['another game', (json) => (json.game = 'bobs27')],
  ])('rejects %s', (_, change) => {
    const json = producerJson();
    change(json);

    expect(Finish121MessageSchema.safeParse(json).success).toBe(false);
  });
});

describe('isFinish121Message', () => {
  it('is a message marked as 121 Finish, readable or not', () => {
    expect(isFinish121Message(producerJson())).toBe(true);
    expect(isFinish121Message({ game: 'finish121' })).toBe(true);
  });

  it.each([[{ gameId: 'x', attempts: [] }], [{ game: 'bobs27' }], [null], ['finish121']])('is not %j', (body) => {
    expect(isFinish121Message(body)).toBe(false);
  });
});

describe('the writes', () => {
  const item = toFinish121Item(producerMessage(), COMPLETED);

  it("stores the player's game, when it was completed, its highest checkout and every attempt", () => {
    expect(item).toEqual({
      idpSubject: 'player-sub',
      gameId: '9e3f1a4b-5c6d-4e7f-8a9b-2c3d4e5f6a7b',
      completedAt: COMPLETED,
      highestCheckout: 125,
      attemptsToHighest: 10,
      attempts: EXAMPLE,
      version: 1,
    });
  });

  it('stores nulls for a game with no checkout', () => {
    expect(toFinish121Item({ ...producerMessage(), attempts: [0] }, COMPLETED)).toMatchObject({
      highestCheckout: null,
      attemptsToHighest: null,
    });
  });

  it('puts the item only if the player does not have the game yet', () => {
    expect(putFinish121Input('finish-121-history', item)).toEqual({
      TableName: 'finish-121-history',
      Item: item,
      ConditionExpression: 'attribute_not_exists(#gameId)',
      ExpressionAttributeNames: { '#gameId': 'gameId' },
    });
  });

  it("improves the player's best item, only for a higher checkout or the same in fewer attempts", () => {
    expect(updateBestCheckoutInput('finish-121-history', 'player-sub', { checkout: 130, attempts: 24 })).toEqual({
      TableName: 'finish-121-history',
      Key: { idpSubject: 'player-sub', gameId: '#best' },
      UpdateExpression: 'SET #checkout = :checkout, #attempts = :attempts',
      ConditionExpression:
        'attribute_not_exists(#checkout) OR #checkout < :checkout OR (#checkout = :checkout AND #attempts > :attempts)',
      ExpressionAttributeNames: { '#checkout': 'bestCheckout', '#attempts': 'bestAttempts' },
      ExpressionAttributeValues: { ':checkout': 130, ':attempts': 24 },
    });
  });
});

describe('persistFinish121', () => {
  const game = (digit: number, attempts: Finish121Message['attempts'], idpSubject = 'player-sub'): Finish121Message => ({
    game: 'finish121',
    idpSubject,
    gameId: `${digit}f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c`,
    attempts,
  });

  it('keeps the game once, however often it arrives, with when it first arrived', async () => {
    const repository = new FakeFinish121Repository();
    const info = vi.spyOn(logger, 'info');

    await persistFinish121(producerMessage(), COMPLETED, repository);
    await persistFinish121(producerMessage(), '2026-12-20T18:40:00.000Z', repository);

    expect(repository.items).toEqual([toFinish121Item(producerMessage(), COMPLETED)]);
    expect(info.mock.calls.map(([, detail]) => (detail as { event?: string }).event)).toEqual([
      'finish_121_completed',
      'finish_121_personal_best',
      undefined,
    ]);
    info.mockRestore();
  });

  it("keeps each player's own personal best: the highest checkout, then the fewest attempts", async () => {
    const repository = new FakeFinish121Repository();
    const best = () => repository.best.get('player-sub');

    await persistFinish121(game(1, [0, 0, 6, 6]), COMPLETED, repository);
    expect(best()).toEqual({ checkout: 122, attempts: 4 });
    await persistFinish121(game(2, [6]), COMPLETED, repository);
    expect(best()).toEqual({ checkout: 122, attempts: 4 });
    await persistFinish121(game(3, [0, 6, 6]), COMPLETED, repository);
    expect(best()).toEqual({ checkout: 122, attempts: 3 });
    await persistFinish121(game(4, [0, 0, 0, 0, 6, 6, 6], 'other-sub'), COMPLETED, repository);
    expect(best()).toEqual({ checkout: 122, attempts: 3 });
    expect(repository.best.get('other-sub')).toEqual({ checkout: 123, attempts: 7 });
  });

  it('keeps a game with no checkout, but never as a personal best', async () => {
    const repository = new FakeFinish121Repository();

    await persistFinish121(game(1, [0, 0]), COMPLETED, repository);

    expect(repository.items).toHaveLength(1);
    expect(repository.best.size).toBe(0);
  });

  it('records the best even for a game already stored: a retry after the best failed to save', async () => {
    const repository = new FakeFinish121Repository();
    vi.spyOn(repository, 'recordBest').mockRejectedValueOnce(new Error('throttled'));

    await expect(persistFinish121(producerMessage(), COMPLETED, repository)).rejects.toThrow('throttled');
    await persistFinish121(producerMessage(), COMPLETED, repository);

    expect(repository.best.get('player-sub')).toEqual({ checkout: 125, attempts: 10 });
  });
});
