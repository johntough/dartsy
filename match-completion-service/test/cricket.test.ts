import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { logger } from '../src/config';
import {
  type CricketMessage,
  CricketMessageSchema,
  isCricketMessage,
  mprHundredths,
  persistCricket,
  putCricketInput,
  readGame,
  toCricketItem,
  updateBestMprInput,
} from '../src/cricket';
import { FakeCricketRepository } from './support/fake-cricket-repository';

/** match-engine's message (test/fixtures/cricket-message.json), as JSON: won 20–17 in 15 darts, 22 marks. */
function producerJson(): Record<string, any> {
  return JSON.parse(readFileSync(new URL('./fixtures/cricket-message.json', import.meta.url), 'utf8'));
}

const producerMessage = (): CricketMessage => CricketMessageSchema.parse(producerJson());

const COMPLETED = '2026-12-21T18:30:00.000Z';
const VISITS: string[][] = producerJson().visits;
const MISSES = ['M', 'M', 'M'];
/** The player closes everything in three visits, the bot missing: 8 darts. */
const QUICK = [['T20', 'T19', 'T18'], MISSES, ['T17', 'T16', 'T15'], MISSES, ['D25', 'S25']];

describe('readGame', () => {
  it('replays the example: the player wins 20–17', () => {
    expect(readGame('player', VISITS)).toEqual({
      possible: true,
      winner: 'player',
      player: { darts: 15, marks: 22, points: 20 },
      botPoints: 17,
    });
  });

  it('wins with everything closed and level on points', () => {
    expect(readGame('player', QUICK)).toMatchObject({ winner: 'player', player: { darts: 8, marks: 21, points: 0 } });
  });

  it("can be the bot's game, whoever threw first", () => {
    expect(readGame('bot', QUICK)).toMatchObject({ possible: true, winner: 'bot', player: { darts: 6 }, botPoints: 0 });
    expect(readGame('player', [MISSES, ...QUICK])).toMatchObject({ winner: 'bot', player: { darts: 9, marks: 0 } });
  });

  it("isn't won behind on points", () => {
    const behind = [['T20', 'T20', 'M'], ['T19', 'T18', 'T17'], MISSES, ['T16', 'T15', 'D25'], MISSES, ['S25', 'T20', 'M']];
    // The bot leads 60–0, so the player closing the last target doesn't win.
    expect(readGame('bot', behind)).toMatchObject({ possible: true, winner: null, botPoints: 60 });
    expect(readGame('bot', behind).player).toEqual({ darts: 9, marks: 21, points: 0 });
  });

  it("scores nothing on a number the other player has closed, and counts only the marks that close it", () => {
    const dead = [['T20', 'M', 'M'], ['T20', 'T20', 'S20']];
    expect(readGame('player', dead)).toMatchObject({ player: { darts: 3, marks: 3, points: 0 }, botPoints: 0 });
    expect(readGame('bot', dead).player).toEqual({ darts: 3, marks: 3, points: 0 });
    expect(readGame('player', [['S20', 'S20', 'D20']]).player).toEqual({ darts: 3, marks: 4, points: 20 });
    expect(readGame('player', [['D25', 'D25', 'M']]).player).toEqual({ darts: 3, marks: 4, points: 25 });
  });

  it.each<[string, string[][]]>([
    ['a short visit before the last', [['T20'], MISSES]],
    ['an empty visit', [[]]],
    ['four darts in a visit', [['M', 'M', 'M', 'M']]],
    ['a dart that is not one', [['T25', 'M', 'M']]],
    ['a dart with something before it', [['XS20', 'M', 'M']]],
    ['a dart with something after it', [['S20X', 'M', 'M']]],
    ['a dart after the win', [...QUICK.slice(0, 4), ['D25', 'S25', 'M']]],
    ['a visit after the win', [...QUICK, MISSES]],
    ['more than 50 rounds each', Array(101).fill(MISSES)],
  ])('refuses %s', (_, visits) => {
    expect(readGame('player', visits).possible).toBe(false);
  });

  it('keeps the first winner, even if the other closes out after', () => {
    const botLater = [...QUICK, ['T20', 'T19', 'T18'], MISSES, ['T17', 'T16', 'T15'], MISSES, ['D25', 'S25']];
    expect(readGame('player', botLater)).toMatchObject({ possible: false, winner: 'player' });
  });

  it('allows 50 rounds each, and a short last visit', () => {
    expect(readGame('player', Array(100).fill(MISSES)).possible).toBe(true);
    expect(readGame('player', [['M']]).possible).toBe(true);
  });
});

describe('mprHundredths', () => {
  it('is the marks per three darts, in hundredths, rounded', () => {
    expect(mprHundredths({ darts: 15, marks: 22 })).toBe(440);
    expect(mprHundredths({ darts: 8, marks: 21 })).toBe(788);
    expect(mprHundredths({ darts: 7, marks: 1 })).toBe(43);
    expect(mprHundredths({ darts: 0, marks: 0 })).toBe(0);
  });
});

describe('CricketMessageSchema', () => {
  it('reads the message match-engine sends', () => {
    expect(producerMessage()).toEqual(producerJson());
  });

  it('drops unknown keys, and takes levels 1 to 6 and either first thrower', () => {
    expect(CricketMessageSchema.parse({ ...producerJson(), extra: true })).not.toHaveProperty('extra');
    for (const botLevel of [1, 6]) {
      expect(CricketMessageSchema.safeParse({ ...producerJson(), botLevel }).success).toBe(true);
    }
    expect(CricketMessageSchema.safeParse({ ...producerJson(), firstThrower: 'bot', visits: QUICK }).success).toBe(true);
  });

  it.each<[string, (json: Record<string, any>) => void]>([
    ['an unfinished game', (json) => json.visits.pop()],
    ['an impossible game', (json) => json.visits.push(MISSES)],
    ['no visits', (json) => (json.visits = [])],
    ['101 visits', (json) => (json.visits = Array(101).fill(MISSES))],
    ['a dart that is not one', (json) => (json.visits[0][2] = 'X')],
    ['a dart that is not a string', (json) => (json.visits[0][2] = 20)],
    ['level 0', (json) => (json.botLevel = 0)],
    ['level 7', (json) => (json.botLevel = 7)],
    ['level 2.5', (json) => (json.botLevel = 2.5)],
    ['an unknown first thrower', (json) => (json.firstThrower = 'someone')],
    ['a gameId that is not a UUID', (json) => (json.gameId = 'game-1')],
    ['an empty subject', (json) => (json.idpSubject = '')],
    ['another game', (json) => (json.game = 'finish121')],
  ])('rejects %s', (_, change) => {
    const json = producerJson();
    change(json);

    expect(CricketMessageSchema.safeParse(json).success).toBe(false);
  });
});

describe('isCricketMessage', () => {
  it('is a message marked as Cricket, readable or not', () => {
    expect(isCricketMessage(producerJson())).toBe(true);
    expect(isCricketMessage({ game: 'cricket' })).toBe(true);
  });

  it.each([[{ gameId: 'x', visits: [] }], [{ game: 'finish121' }], [null], ['cricket']])('is not %j', (body) => {
    expect(isCricketMessage(body)).toBe(false);
  });
});

describe('the writes', () => {
  const item = toCricketItem(producerMessage(), COMPLETED);

  it("stores the player's game, when it was completed, the result, their figures and every visit", () => {
    expect(item).toEqual({
      idpSubject: 'player-sub',
      gameId: '4b8e2f1c-7d3a-4e9b-a5c6-1f2e3d4c5b6a',
      completedAt: COMPLETED,
      botLevel: 3,
      firstThrower: 'player',
      won: true,
      darts: 15,
      marks: 22,
      points: 20,
      botPoints: 17,
      visits: VISITS,
      version: 1,
    });
  });

  it('stores a game the bot won as lost', () => {
    expect(toCricketItem({ ...producerMessage(), firstThrower: 'bot', visits: QUICK }, COMPLETED)).toMatchObject({
      firstThrower: 'bot',
      won: false,
      darts: 6,
    });
  });

  it('puts the item only if the player does not have the game yet', () => {
    expect(putCricketInput('cricket-history', item)).toEqual({
      TableName: 'cricket-history',
      Item: item,
      ConditionExpression: 'attribute_not_exists(#gameId)',
      ExpressionAttributeNames: { '#gameId': 'gameId' },
    });
  });

  it("raises the player's best item, only for a higher MPR", () => {
    expect(updateBestMprInput('cricket-history', 'player-sub', 440)).toEqual({
      TableName: 'cricket-history',
      Key: { idpSubject: 'player-sub', gameId: '#best' },
      UpdateExpression: 'SET #best = :best',
      ConditionExpression: 'attribute_not_exists(#best) OR #best < :best',
      ExpressionAttributeNames: { '#best': 'bestMprHundredths' },
      ExpressionAttributeValues: { ':best': 440 },
    });
  });
});

describe('persistCricket', () => {
  const game = (digit: number, firstThrower: 'player' | 'bot', visits: string[][], idpSubject = 'player-sub'): CricketMessage => ({
    game: 'cricket',
    idpSubject,
    gameId: `${digit}f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c`,
    botLevel: 2,
    firstThrower,
    visits,
  });

  it('keeps the game once, however often it arrives, with when it first arrived', async () => {
    const repository = new FakeCricketRepository();
    const info = vi.spyOn(logger, 'info');

    await persistCricket(producerMessage(), COMPLETED, repository);
    await persistCricket(producerMessage(), '2026-12-21T18:40:00.000Z', repository);

    expect(repository.items).toEqual([toCricketItem(producerMessage(), COMPLETED)]);
    expect(info.mock.calls.map(([, detail]) => (detail as { event?: string }).event)).toEqual([
      'cricket_completed',
      'cricket_personal_best',
      undefined,
    ]);
    expect(info.mock.calls[0]![1]).toMatchObject({ botLevel: 3, won: true, mprHundredths: 440 });
    info.mockRestore();
  });

  it("keeps each player's own best MPR, won or lost", async () => {
    const repository = new FakeCricketRepository();
    const best = () => repository.best.get('player-sub');

    await persistCricket(game(1, 'player', VISITS), COMPLETED, repository);
    expect(best()).toBe(440);
    await persistCricket(game(2, 'player', [MISSES, ...QUICK]), COMPLETED, repository);
    expect(best()).toBe(440);
    await persistCricket(game(3, 'player', QUICK), COMPLETED, repository);
    expect(best()).toBe(788);
    await persistCricket(game(4, 'bot', [MISSES, ...QUICK.slice(0, 4), ['T20', 'D25', 'S25']], 'other-sub'), COMPLETED, repository);
    expect(best()).toBe(788);
    expect(repository.items.at(-1)).toMatchObject({ idpSubject: 'other-sub', won: true });
  });

  it('records the best even for a game already stored: a retry after the best failed to save', async () => {
    const repository = new FakeCricketRepository();
    vi.spyOn(repository, 'recordBest').mockRejectedValueOnce(new Error('throttled'));

    await expect(persistCricket(producerMessage(), COMPLETED, repository)).rejects.toThrow('throttled');
    await persistCricket(producerMessage(), COMPLETED, repository);

    expect(repository.best.get('player-sub')).toBe(440);
  });
});
