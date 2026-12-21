import { beforeEach, describe, expect, it } from 'vitest';
import { CricketHistoryService, toBestMpr, toCricketEntry } from '../src/cricket-history';
import { decodeCursor } from '../src/round-the-board-history';
import { FakeCricketHistoryRepository, cricketBest, cricketItem } from './fakes';

const at = (minute: number) => `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000Z`;

describe('CricketHistoryService', () => {
  let repository: FakeCricketHistoryRepository;
  let service: CricketHistoryService;

  beforeEach(() => {
    repository = new FakeCricketHistoryRepository();
    service = new CricketHistoryService(repository);
  });

  async function seedGames(count: number): Promise<void> {
    for (let i = 0; i < count; i++) await repository.seed(cricketItem(`g${i}`, at(i)));
  }

  it('lists a page of exactly 20 games, newest first, with no cursor', async () => {
    await seedGames(20);

    const page = await service.list('alice', undefined);

    expect(page.games.map((game) => game.gameId)).toEqual(Array.from({ length: 20 }, (_, i) => `g${19 - i}`));
    expect(page.nextCursor).toBeNull();
  });

  it('gives a cursor after 20 games that carries on from the 20th, with the personal best on every page', async () => {
    await seedGames(22);
    await repository.seed(cricketBest(262));

    const first = await service.list('alice', undefined);
    expect(first.games).toHaveLength(20);
    expect(first.best).toBe(262);
    expect(decodeCursor(first.nextCursor!)).toEqual({ completedAt: at(2), gameId: 'g2' });

    const second = await service.list('alice', first.nextCursor!);
    expect(second.games.map((game) => game.gameId)).toEqual(['g1', 'g0']);
    expect(second).toMatchObject({ nextCursor: null, best: 262 });
  });

  it('has no personal best without one kept', async () => {
    await seedGames(1);

    expect((await service.list('alice', undefined)).best).toBeNull();
  });
});

describe('toBestMpr', () => {
  it('reads the MPR in hundredths, or null with no item', () => {
    expect(toBestMpr(cricketBest(262))).toBe(262);
    expect(toBestMpr(undefined)).toBeNull();
  });

  it.each([
    ['no MPR', {}],
    ['a fraction', { bestMprHundredths: 262.5 }],
  ])('fails on an item with %s', (_, item) => {
    expect(() => toBestMpr(item)).toThrow();
  });
});

describe('toCricketEntry', () => {
  it('is the game without its key or version', () => {
    const { idpSubject: _, version: __, ...entry } = cricketItem('g1', at(1));
    expect(toCricketEntry(cricketItem('g1', at(1)))).toEqual(entry);
  });

  it('reads a lost game, levels 1 and 6, the bot first, and 100 visits', () => {
    const lost = { won: false, botLevel: 1, firstThrower: 'bot', visits: Array(100).fill(['M', 'M', 'M']) };
    expect(toCricketEntry({ ...cricketItem('g1', at(1)), ...lost })).toMatchObject(lost);
    expect(toCricketEntry({ ...cricketItem('g1', at(1)), botLevel: 6 }).botLevel).toBe(6);
  });

  it.each<[string, (item: Record<string, any>) => void]>([
    ['no visits', (item) => (item.visits = [])],
    ['101 visits', (item) => (item.visits = Array(101).fill(['M']))],
    ['level 0', (item) => (item.botLevel = 0)],
    ['level 7', (item) => (item.botLevel = 7)],
    ['an unknown first thrower', (item) => (item.firstThrower = 'someone')],
    ['no result', (item) => delete item.won],
    ['a fraction of a mark', (item) => (item.marks = 1.5)],
    ['a fraction of a dart', (item) => (item.darts = 1.5)],
    ['a fraction of a point', (item) => (item.points = 1.5)],
    ["a fraction of the bot's points", (item) => (item.botPoints = 1.5)],
  ])('fails on an item with %s, rather than show it wrongly', (_, change) => {
    const item = cricketItem('g1', at(1));
    change(item);

    expect(() => toCricketEntry(item)).toThrow();
  });
});
