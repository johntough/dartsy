import { beforeEach, describe, expect, it } from 'vitest';
import { Bobs27HistoryService, toBestScore, toBobs27Entry } from '../src/bobs-27-history';
import { decodeCursor } from '../src/round-the-board-history';
import { FakeBobs27HistoryRepository, bobs27Best, bobs27Item } from './fakes';

const at = (minute: number) => `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000Z`;

describe('Bobs27HistoryService', () => {
  let repository: FakeBobs27HistoryRepository;
  let service: Bobs27HistoryService;

  beforeEach(() => {
    repository = new FakeBobs27HistoryRepository();
    service = new Bobs27HistoryService(repository);
  });

  async function seedGames(count: number): Promise<void> {
    for (let i = 0; i < count; i++) await repository.seed(bobs27Item(`g${i}`, at(i)));
  }

  it('lists a page of exactly 20 games, newest first, with no cursor', async () => {
    await seedGames(20);

    const page = await service.list('alice', undefined);

    expect(page.games.map((game) => game.gameId)).toEqual(Array.from({ length: 20 }, (_, i) => `g${19 - i}`));
    expect(page.nextCursor).toBeNull();
  });

  it('gives a cursor after 20 games that carries on from the 20th, with the personal best on every page', async () => {
    await seedGames(22);
    await repository.seed(bobs27Best(187));

    const first = await service.list('alice', undefined);
    expect(first.games).toHaveLength(20);
    expect(first.bestScore).toBe(187);
    expect(decodeCursor(first.nextCursor!)).toEqual({ completedAt: at(2), gameId: 'g2' });

    const second = await service.list('alice', first.nextCursor!);
    expect(second.games.map((game) => game.gameId)).toEqual(['g1', 'g0']);
    expect(second).toMatchObject({ nextCursor: null, bestScore: 187 });
  });

  it('has no personal best when every game was a bust', async () => {
    await seedGames(1);

    expect((await service.list('alice', undefined)).bestScore).toBeNull();
  });
});

describe('toBestScore', () => {
  it.each([['no score', {}], ['a fraction', { bestScore: 20.5 }]])('fails on an item with %s', (_, item) => {
    expect(() => toBestScore(item)).toThrow();
  });
});

describe('toBobs27Entry', () => {
  it('is the game without its key or version', () => {
    expect(toBobs27Entry(bobs27Item('g1', at(1)))).toEqual({
      gameId: 'g1',
      completedAt: at(1),
      score: -3,
      hitsPerDouble: [0, 0, 0, 0, 0],
    });
  });

  it.each<[string, (item: Record<string, any>) => void]>([
    ['no rounds', (item) => (item.hitsPerDouble = [])],
    ['22 rounds', (item) => (item.hitsPerDouble = Array(22).fill(1))],
    ['no score', (item) => delete item.score],
    ['a score that is a fraction', (item) => (item.score = 20.5)],
    ['a fraction of a hit', (item) => (item.hitsPerDouble[0] = 1.5)],
  ])('fails on an item with %s, rather than show it wrongly', (_, change) => {
    const item = bobs27Item('g1', at(1));
    change(item);

    expect(() => toBobs27Entry(item)).toThrow();
  });
});
