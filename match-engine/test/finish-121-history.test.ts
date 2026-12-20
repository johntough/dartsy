import { beforeEach, describe, expect, it } from 'vitest';
import { Finish121HistoryService, toBestCheckout, toFinish121Entry } from '../src/finish-121-history';
import { decodeCursor } from '../src/round-the-board-history';
import { FakeFinish121HistoryRepository, finish121Best, finish121Item } from './fakes';

const at = (minute: number) => `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000Z`;

describe('Finish121HistoryService', () => {
  let repository: FakeFinish121HistoryRepository;
  let service: Finish121HistoryService;

  beforeEach(() => {
    repository = new FakeFinish121HistoryRepository();
    service = new Finish121HistoryService(repository);
  });

  async function seedGames(count: number): Promise<void> {
    for (let i = 0; i < count; i++) await repository.seed(finish121Item(`g${i}`, at(i)));
  }

  it('lists a page of exactly 20 games, newest first, with no cursor', async () => {
    await seedGames(20);

    const page = await service.list('alice', undefined);

    expect(page.games.map((game) => game.gameId)).toEqual(Array.from({ length: 20 }, (_, i) => `g${19 - i}`));
    expect(page.nextCursor).toBeNull();
  });

  it('gives a cursor after 20 games that carries on from the 20th, with the personal best on every page', async () => {
    await seedGames(22);
    await repository.seed(finish121Best({ checkout: 130, attempts: 24 }));

    const first = await service.list('alice', undefined);
    expect(first.games).toHaveLength(20);
    expect(first.best).toEqual({ checkout: 130, attempts: 24 });
    expect(decodeCursor(first.nextCursor!)).toEqual({ completedAt: at(2), gameId: 'g2' });

    const second = await service.list('alice', first.nextCursor!);
    expect(second.games.map((game) => game.gameId)).toEqual(['g1', 'g0']);
    expect(second).toMatchObject({ nextCursor: null, best: { checkout: 130, attempts: 24 } });
  });

  it('has no personal best without one kept', async () => {
    await seedGames(1);

    expect((await service.list('alice', undefined)).best).toBeNull();
  });
});

describe('toBestCheckout', () => {
  it.each([
    ['no checkout', { bestAttempts: 3 }],
    ['no attempts', { bestCheckout: 130 }],
    ['a fraction', { bestCheckout: 130.5, bestAttempts: 3 }],
    ['a fraction of an attempt', { bestCheckout: 130, bestAttempts: 3.5 }],
  ])('fails on an item with %s', (_, item) => {
    expect(() => toBestCheckout(item)).toThrow();
  });
});

describe('toFinish121Entry', () => {
  it('is the game without its key or version', () => {
    expect(toFinish121Entry(finish121Item('g1', at(1)))).toEqual({
      gameId: 'g1',
      completedAt: at(1),
      highestCheckout: 121,
      attemptsToHighest: 2,
      attempts: [0, 6, 0],
    });
  });

  it('reads a game with no checkout, and one of 500 attempts', () => {
    const none = { highestCheckout: null, attemptsToHighest: null, attempts: Array(500).fill(0) };
    expect(toFinish121Entry({ ...finish121Item('g1', at(1)), ...none })).toMatchObject(none);
  });

  it.each<[string, (item: Record<string, any>) => void]>([
    ['no attempts', (item) => (item.attempts = [])],
    ['501 attempts', (item) => (item.attempts = Array(501).fill(0))],
    ['no highest checkout', (item) => delete item.highestCheckout],
    ['a checkout that is a fraction', (item) => (item.highestCheckout = 121.5)],
    ['no attempts to it', (item) => delete item.attemptsToHighest],
    ['a fraction of an attempt to it', (item) => (item.attemptsToHighest = 1.5)],
    ['a fraction of a dart', (item) => (item.attempts[0] = 1.5)],
  ])('fails on an item with %s, rather than show it wrongly', (_, change) => {
    const item = finish121Item('g1', at(1));
    change(item);

    expect(() => toFinish121Entry(item)).toThrow();
  });
});
