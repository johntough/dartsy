import { describe, expect, it } from 'vitest';
import { type Finish121Request, Finish121RequestSchema, Finish121Service, isPossibleGame } from '../src/finish-121';
import { FakeRoundTheBoardPublisher } from './fakes';

/** The spec's example: 125, in 10 attempts. */
const EXAMPLE: Finish121Request['attempts'] = [0, 9, 3, 0, 6, 6, 9, 0, 6, 9, 0, 0];
const GAME = { gameId: '9e3f1a4b-5c6d-4e7f-8a9b-2c3d4e5f6a7b', attempts: EXAMPLE };

describe('isPossibleGame', () => {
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
    expect(isPossibleGame(attempts)).toBe(true);
  });

  it.each<[string, number[]]>([
    ['another attempt after 170', [...Array(50).fill(6), 0]],
    ...[159, 162, 163, 165, 166, 168, 169].map((target): [string, number[]] => [
      `three darts at ${target}`,
      [...Array(target - 121).fill(6), 3],
    ]),
    ['three darts at 159, after a miss at 121, the lowest base', [0, ...Array(38).fill(6), 3]],
  ])('refuses %s', (_, attempts) => {
    expect(isPossibleGame(attempts)).toBe(false);
  });
});

describe('Finish121RequestSchema', () => {
  it('accepts a game, dropping anything else in the body, with as many as 500 attempts', () => {
    expect(Finish121RequestSchema.parse({ ...GAME, idpSubject: 'someone-else', highestCheckout: 170 })).toEqual(GAME);
    expect(Finish121RequestSchema.safeParse({ ...GAME, attempts: Array(500).fill(0) }).success).toBe(true);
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
  ])('rejects %s', (_, change) => {
    const json = structuredClone(GAME) as Record<string, any>;
    change(json);

    expect(Finish121RequestSchema.safeParse(json).success).toBe(false);
  });
});

describe('Finish121Service', () => {
  it("publishes the game as the player's, marked as 121 Finish", async () => {
    const publisher = new FakeRoundTheBoardPublisher();

    await new Finish121Service(publisher).complete('alice', GAME);

    expect(publisher.published).toEqual([{ game: 'finish121', idpSubject: 'alice', ...GAME }]);
  });

  it('passes on a failed publish', async () => {
    const publisher = new FakeRoundTheBoardPublisher();
    publisher.failWith = new Error('queue unavailable');

    await expect(new Finish121Service(publisher).complete('alice', GAME)).rejects.toThrow('queue unavailable');
  });
});
