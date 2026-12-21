import { describe, expect, it } from 'vitest';
import { type CricketRequest, CricketRequestSchema, CricketService, isFinishedGame } from '../src/cricket';
import { FakeRoundTheBoardPublisher } from './fakes';

const MISSES = ['M', 'M', 'M'];
/** The player closes everything in three visits, the bot missing: 8 darts. */
const QUICK = [['T20', 'T19', 'T18'], MISSES, ['T17', 'T16', 'T15'], MISSES, ['D25', 'S25']];
/** The spec's example: won 20–17. */
const EXAMPLE = [
  ['T20', 'S20', 'M'],
  ['S19', 'S19', 'M'],
  ['T19', 'M', 'S18'],
  ['S19', 'T17', 'M'],
  ['D18', 'S17', 'M'],
  ['S17', 'T16', 'M'],
  ['D17', 'T16', 'S16'],
  ['T15', 'M', 'M'],
  ['T15', 'D25', 'S25'],
];
const GAME: CricketRequest = {
  gameId: '4b8e2f1c-7d3a-4e9b-a5c6-1f2e3d4c5b6a',
  botLevel: 3,
  firstThrower: 'player',
  visits: EXAMPLE,
};

describe('isFinishedGame', () => {
  it.each<[string, string[][]]>([
    ['the example, won 20–17', EXAMPLE],
    ['won level on points', QUICK],
    ['won by the side throwing second', [MISSES, ...QUICK]],
    ['won with the last of three darts', [...QUICK.slice(0, 4), ['M', 'D25', 'S25']]],
    [
      'won by catching up on points, after the other side scored 51',
      [['T20', 'T19', 'T18'], ['T17', 'T17', 'M'], ['T17', 'T16', 'T15'], MISSES, ['D25', 'S25', 'T20']],
    ],
  ])('accepts a game %s', (_, visits) => {
    expect(isFinishedGame(visits)).toBe(true);
  });

  it.each<[string, string[][]]>([
    ['not won yet', QUICK.slice(0, 4)],
    [
      'with everything closed but 51 behind on points',
      [['T20', 'T19', 'T18'], ['T17', 'T17', 'M'], ['T17', 'T16', 'T15'], MISSES, ['D25', 'S25']],
    ],
    [
      'with everything closed but behind, the extra darts on a number both sides had closed',
      [['T20', 'T19', 'T18'], ['T17', 'T17', 'M'], ['T17', 'T17', 'T16'], MISSES, ['T15', 'D25', 'S25']],
    ],
    ['with a dart after the win', [...QUICK.slice(0, 4), ['D25', 'S25', 'M']]],
    ['with a visit after the win', [...QUICK, MISSES]],
    ['with a short visit before the last', [['T20', 'T19', 'T18'], ['M'], ['T17', 'T16', 'T15'], MISSES, ['D25', 'S25']]],
    ['with an empty visit', [...QUICK.slice(0, 4), []]],
    ['with four darts in a visit', [['T20', 'T19', 'T18', 'M'], MISSES, ['T17', 'T16', 'T15'], MISSES, ['D25', 'S25']]],
    // Each in a game that would be finished without it.
    ['with a treble bull', [...QUICK.slice(0, 3), ['T25', 'M', 'M'], ['D25', 'S25']]],
    ['with a dart outside 15 to 20', [...QUICK.slice(0, 3), ['T14', 'M', 'M'], ['D25', 'S25']]],
    ['with something before a dart', [...QUICK.slice(0, 3), ['XT20', 'M', 'M'], ['D25', 'S25']]],
    ['with something after a dart', [...QUICK.slice(0, 3), ['T20X', 'M', 'M'], ['D25', 'S25']]],
    ['with a miss written otherwise', [...QUICK.slice(0, 3), ['m', 'M', 'M'], ['D25', 'S25']]],
    ['over 50 rounds each', [...Array(96).fill(MISSES), ...QUICK]],
  ])('refuses a game %s', (_, visits) => {
    expect(isFinishedGame(visits)).toBe(false);
  });

  it('accepts a win in the 100th visit, the last there can be', () => {
    expect(isFinishedGame([...Array(95).fill(MISSES), ...QUICK])).toBe(true);
  });
});

describe('CricketRequestSchema', () => {
  it('accepts a game, dropping anything else in the body', () => {
    expect(CricketRequestSchema.parse({ ...GAME, idpSubject: 'someone-else', won: false })).toEqual(GAME);
  });

  it.each<[string, (json: Record<string, any>) => void]>([
    ['an unfinished game', (json) => json.visits.pop()],
    ['no visits', (json) => (json.visits = [])],
    ['101 visits', (json) => (json.visits = Array(101).fill(MISSES))],
    ['a dart that is not a string', (json) => (json.visits[0][0] = 60)],
    ['level 0', (json) => (json.botLevel = 0)],
    ['level 7', (json) => (json.botLevel = 7)],
    ['level 2.5', (json) => (json.botLevel = 2.5)],
    ['no level', (json) => delete json.botLevel],
    ['an unknown first thrower', (json) => (json.firstThrower = 'someone')],
    ['a gameId that is not a UUID', (json) => (json.gameId = 'game-1')],
    ['no gameId', (json) => delete json.gameId],
  ])('rejects %s', (_, change) => {
    const json = structuredClone(GAME) as Record<string, any>;
    change(json);

    expect(CricketRequestSchema.safeParse(json).success).toBe(false);
  });

  it('accepts levels 1 and 6, and the bot throwing first', () => {
    for (const botLevel of [1, 6]) expect(CricketRequestSchema.safeParse({ ...GAME, botLevel }).success).toBe(true);
    expect(CricketRequestSchema.safeParse({ ...GAME, firstThrower: 'bot', visits: QUICK }).success).toBe(true);
  });
});

describe('CricketService', () => {
  it("publishes the game as the player's, marked as Cricket", async () => {
    const publisher = new FakeRoundTheBoardPublisher();

    await new CricketService(publisher).complete('alice', GAME);

    expect(publisher.published).toEqual([{ game: 'cricket', idpSubject: 'alice', ...GAME }]);
  });

  it('passes on a failed publish', async () => {
    const publisher = new FakeRoundTheBoardPublisher();
    publisher.failWith = new Error('queue unavailable');

    await expect(new CricketService(publisher).complete('alice', GAME)).rejects.toThrow('queue unavailable');
  });
});
