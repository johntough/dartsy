import { beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '@dartsy/shared/http';
import { MatchHistoryService, PAGE_SIZE, decodeCursor, encodeCursor, toDetail, toEntry } from '../src/match-history';
import { FakeMatchHistoryRepository, historyItem } from './fakes';

const at = (minute: number) => `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000Z`;

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
}

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected a throw');
}

describe('MatchHistoryService', () => {
  let repository: FakeMatchHistoryRepository;
  let service: MatchHistoryService;

  beforeEach(() => {
    repository = new FakeMatchHistoryRepository();
    service = new MatchHistoryService(repository);
  });

  async function seedMatches(count: number): Promise<void> {
    for (let i = 0; i < count; i++) {
      await repository.seed(historyItem(`m${i}`, at(i)));
    }
  }

  const ids = (page: { matches: { matchId: string }[] }) => page.matches.map((match) => match.matchId);

  it('is a page of 20', () => {
    expect(PAGE_SIZE).toBe(20);
  });

  it('has no cursor when every match fits on the page, even exactly', async () => {
    await seedMatches(PAGE_SIZE);

    const page = await service.list('alice', undefined);

    expect(page.matches).toHaveLength(PAGE_SIZE);
    expect(page.nextCursor).toBeNull();
  });

  it('hands out a cursor after the last match on a full page, which the next page starts after', async () => {
    await seedMatches(PAGE_SIZE + 1);

    const first = await service.list('alice', undefined);
    const second = await service.list('alice', first.nextCursor!);

    expect(ids(first)).toEqual(Array.from({ length: PAGE_SIZE }, (_, i) => `m${PAGE_SIZE - i}`));
    expect(decodeCursor(first.nextCursor!)).toEqual({ completedAt: at(1), matchId: 'm1' });
    expect(ids(second)).toEqual(['m0']);
    expect(second.nextCursor).toBeNull();
  });

  it('is an empty page for a player with no matches', async () => {
    expect(await service.list('alice', undefined)).toEqual({ matches: [], nextCursor: null });
  });

  it('is a 400 for a cursor it never handed out, before reading anything', async () => {
    const error = await rejection(service.list('alice', 'nonsense'));
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ statusCode: 400 });
  });

  it('finds one of the caller\'s matches, and is a 404 for any other', async () => {
    await repository.seed(historyItem('m1', at(1)));

    expect((await service.find('alice', 'm1')).matchId).toBe('m1');
    expect(await rejection(service.find('bob', 'm1'))).toMatchObject({ statusCode: 404 });
    expect(await rejection(service.find('alice', 'missing'))).toMatchObject({ statusCode: 404 });
  });
});

describe('cursors', () => {
  it('round-trip the keys of a match, and nothing else', () => {
    const cursor = encodeCursor({ completedAt: at(5), matchId: 'm5', summary: {} } as never);

    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(cursor)).toEqual({ completedAt: at(5), matchId: 'm5' });
    expect(JSON.parse(Buffer.from(cursor, 'base64url').toString())).toEqual({ completedAt: at(5), matchId: 'm5' });
  });

  it.each([
    ['not base64 JSON', 'not-a-cursor'],
    ['JSON, but not an object', Buffer.from('[1]').toString('base64url')],
    ['missing the match', Buffer.from(JSON.stringify({ completedAt: at(1) })).toString('base64url')],
    ['missing the time', Buffer.from(JSON.stringify({ matchId: 'm1' })).toString('base64url')],
    ['empty keys', Buffer.from(JSON.stringify({ completedAt: '', matchId: '' })).toString('base64url')],
    ['an empty match ID', Buffer.from(JSON.stringify({ completedAt: at(1), matchId: '' })).toString('base64url')],
    ['an empty time', Buffer.from(JSON.stringify({ completedAt: '', matchId: 'm1' })).toString('base64url')],
    ['numbers', Buffer.from(JSON.stringify({ completedAt: 1, matchId: 2 })).toString('base64url')],
  ])('are a 400 when %s', (_, cursor) => {
    const error = thrown(() => decodeCursor(cursor));
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ statusCode: 400 });
  });
});

describe('reading stored items', () => {
  it('reads a field a later version adds, missing from an older item, as 0, false or null', () => {
    const item = historyItem('m1', at(1), (stored) => {
      delete stored.summary.opponentIsBot;
      delete stored.summary.player.firstNineScore;
      delete stored.summary.opponent.location;
    });

    const entry = toEntry(item);

    expect(entry.opponentIsBot).toBe(false);
    expect(entry.player.firstNineScore).toBe(0);
    expect(entry.opponent.location).toBeNull();
    expect(entry).not.toHaveProperty('legs');
    expect(entry).not.toHaveProperty('idpSubject');
    expect(entry).not.toHaveProperty('version');
  });

  it('reads the legs of a detail, and none from an item without', () => {
    const item = historyItem('m1', at(1));
    expect(toDetail(item).legs).toEqual(item.legs);
    expect(toDetail(historyItem('m1', at(1), (stored) => delete stored.legs)).legs).toEqual([]);
  });

  it('fails on an item with no summary, rather than showing an empty match', () => {
    expect(() => toEntry(historyItem('m1', at(1), (stored) => delete stored.summary))).toThrow();
  });
});
