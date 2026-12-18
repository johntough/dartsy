import { beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '@dartsy/shared/http';
import {
  PAGE_SIZE,
  RoundTheBoardHistoryService,
  decodeCursor,
  encodeCursor,
  toBest,
  toRoundTheBoardEntry,
} from '../src/round-the-board-history';
import { FakeRoundTheBoardHistoryRepository, roundTheBoardBest, roundTheBoardItem } from './fakes';

const at = (minute: number) => `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000Z`;

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
}

describe('RoundTheBoardHistoryService', () => {
  let repository: FakeRoundTheBoardHistoryRepository;
  let service: RoundTheBoardHistoryService;

  beforeEach(() => {
    repository = new FakeRoundTheBoardHistoryRepository();
    service = new RoundTheBoardHistoryService(repository);
  });

  async function seedGames(count: number): Promise<void> {
    for (let i = 0; i < count; i++) await repository.seed(roundTheBoardItem(`g${i}`, at(i)));
  }

  it('pages 20 games at a time', () => {
    expect(PAGE_SIZE).toBe(20);
  });

  it('lists every game, newest first, with no cursor when there are no more', async () => {
    await seedGames(3);

    const page = await service.list('alice', undefined);

    expect(page.games.map((game) => game.gameId)).toEqual(['g2', 'g1', 'g0']);
    expect(page.nextCursor).toBeNull();
  });

  it('has no cursor on a page of exactly 20 games', async () => {
    await seedGames(20);

    const page = await service.list('alice', undefined);

    expect(page.games).toHaveLength(20);
    expect(page.nextCursor).toBeNull();
  });

  it('gives a cursor after 20 games that carries on from the 20th', async () => {
    await seedGames(25);

    const first = await service.list('alice', undefined);
    expect(first.games).toHaveLength(20);
    expect(first.games.at(-1)?.gameId).toBe('g5');
    expect(decodeCursor(first.nextCursor!)).toEqual({ completedAt: at(5), gameId: 'g5' });

    const second = await service.list('alice', first.nextCursor!);
    expect(second.games.map((game) => game.gameId)).toEqual(['g4', 'g3', 'g2', 'g1', 'g0']);
    expect(second.nextCursor).toBeNull();
  });

  it("has the caller's personal best on every page, and none before their first game", async () => {
    expect((await service.list('alice', undefined)).bestTotalDarts).toBeNull();

    await seedGames(25);
    await repository.seed(roundTheBoardBest(23));
    await repository.seed(roundTheBoardBest(20, 'bob'));

    const first = await service.list('alice', undefined);
    expect(first.bestTotalDarts).toBe(23);
    expect((await service.list('alice', first.nextCursor!)).bestTotalDarts).toBe(23);
  });

  it("only ever lists the caller's games, whatever the cursor", async () => {
    await repository.seed(roundTheBoardItem('g-bob', at(1), 'bob'));

    const cursor = encodeCursor({ completedAt: at(2), gameId: 'g-bob' });

    expect((await service.list('alice', cursor)).games).toEqual([]);
  });

  it.each([
    ['not base64 JSON', '!!!'],
    ['JSON of the wrong shape', Buffer.from(JSON.stringify({ completedAt: at(1) })).toString('base64url')],
    ['empty keys', Buffer.from(JSON.stringify({ completedAt: '', gameId: '' })).toString('base64url')],
  ])('rejects a cursor that is %s with a 400', async (_, cursor) => {
    const error = await rejection(service.list('alice', cursor));

    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).statusCode).toBe(400);
  });
});

describe('cursors', () => {
  it('round-trip a key, and hold nothing else', () => {
    const cursor = encodeCursor({ completedAt: at(1), gameId: 'g1', idpSubject: 'bob' } as never);

    expect(decodeCursor(cursor)).toEqual({ completedAt: at(1), gameId: 'g1' });
    expect(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))).toEqual({ completedAt: at(1), gameId: 'g1' });
  });
});

describe('toBest', () => {
  it('is the darts of the personal best item, or null with none', () => {
    expect(toBest(roundTheBoardBest(23))).toBe(23);
    expect(toBest(undefined)).toBeNull();
  });

  it.each([['no darts', {}], ['a fraction', { bestTotalDarts: 20.5 }]])('fails on an item with %s', (_, item) => {
    expect(() => toBest(item)).toThrow();
  });
});

describe('toRoundTheBoardEntry', () => {
  it('is the game without its key or version', () => {
    expect(toRoundTheBoardEntry(roundTheBoardItem('g1', at(1), 'alice', 4))).toEqual({
      gameId: 'g1',
      completedAt: at(1),
      totalDarts: 23,
      dartsPerDouble: [...Array(19).fill(1), 4],
    });
  });

  it.each<[string, (item: Record<string, any>) => void]>([
    ['19 doubles', (item) => item.dartsPerDouble.pop()],
    ['no total', (item) => delete item.totalDarts],
    ['a fraction of a dart', (item) => (item.dartsPerDouble[0] = 1.5)],
    ['a total that is a fraction', (item) => (item.totalDarts = 20.5)],
  ])('fails on an item with %s, rather than show it wrongly', (_, change) => {
    const item = roundTheBoardItem('g1', at(1));
    change(item);

    expect(() => toRoundTheBoardEntry(item)).toThrow();
  });
});
