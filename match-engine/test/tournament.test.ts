import { beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '../src/http';
import {
  CreateTournamentRequestSchema,
  type CreateTournamentRequest,
  PAGE_SIZE,
  RecordResultRequestSchema,
  RenamePlayerRequestSchema,
  SEARCH_MAX_PAGES,
  SEARCH_PAGE_ITEMS,
  StoredTournamentSchema,
  TournamentService,
  decodeCursor,
  encodeCursor,
  toSummary,
} from '../src/tournament';
import type { StoredTournament } from '../src/tournament-bracket';
import { FakeTournamentRepository, fixedRng, storedTournament, tournamentId } from './fakes';

const NOW = new Date('2026-12-16T20:00:00.000Z');
const ID = tournamentId(1);

async function rejection(promise: Promise<unknown>): Promise<HttpError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpError) return error;
    throw error;
  }
  throw new Error('expected a rejection');
}

function createRequest(change: Partial<CreateTournamentRequest> = {}): CreateTournamentRequest {
  return {
    tournamentId: ID,
    name: 'Friday Knockout',
    venueName: 'The Crown',
    format: { kind: 'fixed', bestOf: 5 },
    players: ['Ann', 'Bob', 'Cat', 'Dan', 'Eve'],
    ...change,
  };
}

describe('TournamentService', () => {
  let repository: FakeTournamentRepository;
  let service: TournamentService;

  beforeEach(() => {
    repository = new FakeTournamentRepository();
    // The rng that keeps names in the order given: Fisher-Yates picks i at each step.
    service = new TournamentService(repository, (max) => max - 1, () => NOW);
  });

  /** Stores a tournament as the service would have made it. */
  async function seed(change: Partial<StoredTournament> = {}): Promise<StoredTournament> {
    const tournament = storedTournament({ tournamentId: ID, ...change });
    await repository.create(tournament);
    return tournament;
  }

  describe('create', () => {
    it('makes the draw and stores the tournament, at version 1 with no results', async () => {
      await service.create('alice', 'Alice', createRequest());

      expect(repository.tournaments.get(ID)).toEqual({
        tournamentId: ID,
        feed: 'ALL',
        creatorSubject: 'alice',
        creatorName: 'Alice',
        name: 'Friday Knockout',
        nameKey: 'friday-knockout',
        venueKey: 'the-crown',
        venueName: 'The Crown',
        createdAt: '2026-12-16T20:00:00.000Z',
        format: { kind: 'fixed', bestOf: 5 },
        lines: ['Ann', null, 'Bob', 'Cat', 'Dan', null, 'Eve', null],
        results: [null, null, null, null, null, null, null],
        playerCount: 5,
        status: 'inProgress',
        version: 1,
      });
    });

    it("stores without reading anything back when the ID is new", async () => {
      repository.find = () => {
        throw new Error('should not read');
      };

      expect((await service.create('alice', 'Alice', createRequest())).tournamentId).toBe(ID);
    });

    it('is a 409 when the ID is taken but the tournament has gone by the time it is read', async () => {
      repository.create = async () => false;

      expect((await rejection(service.create('alice', 'Alice', createRequest()))).statusCode).toBe(409);
    });

    it('dates the tournament by the system clock by default', async () => {
      const before = Date.now();
      await new TournamentService(repository, () => 0).create('alice', 'Alice', createRequest());

      const createdAt = Date.parse(repository.tournaments.get(ID)!.createdAt);
      expect(createdAt).toBeGreaterThanOrEqual(before);
      expect(createdAt).toBeLessThanOrEqual(Date.now());
    });

    it('draws with the rng it was given', async () => {
      service = new TournamentService(repository, fixedRng(1, 0, 1), () => NOW);
      await service.create('alice', 'Alice', createRequest({ players: ['Ann', 'Bob', 'Cat', 'Dan'] }));

      expect(repository.tournaments.get(ID)?.lines).toEqual(['Cat', 'Dan', 'Ann', 'Bob']);
    });

    it('returns the tournament as its creator sees it', async () => {
      const view = await service.create('alice', 'Alice', createRequest());

      expect(view).toMatchObject({ tournamentId: ID, isCreator: true, version: 1, status: 'inProgress', champion: null });
      expect(view.rounds.map((round) => round.name)).toEqual(['Quarter-finals', 'Semi-finals', 'Final']);
    });

    it("files it under an existing venue's first spelling", async () => {
      await seed({ tournamentId: tournamentId(2), venueName: 'The Rose & Crown', venueKey: 'the-rose-and-crown' });

      const view = await service.create('alice', 'Alice', createRequest({ venueName: 'the rose and crown' }));

      expect(view).toMatchObject({ venueKey: 'the-rose-and-crown', venueName: 'The Rose & Crown' });
      expect(repository.venueItems.get('the-rose-and-crown')?.tournamentCount).toBe(2);
    });

    it('returns the stored tournament for a resend, without a second draw', async () => {
      const first = await service.create('alice', 'Alice', createRequest());
      service = new TournamentService(repository, () => 0, () => new Date('2026-12-17T00:00:00.000Z'));

      const again = await service.create('alice', 'Alice', createRequest());

      expect(again).toEqual(first);
      expect(repository.venueItems.get('the-crown')?.tournamentCount).toBe(1);
    });

    it("is a 409 when the ID is someone else's tournament", async () => {
      await service.create('bob', 'Bob', createRequest());

      expect((await rejection(service.create('alice', 'Alice', createRequest()))).statusCode).toBe(409);
    });
  });

  describe('find', () => {
    it('gives any caller the tournament, telling them whether they made it', async () => {
      await seed();

      expect(await service.find(ID, 'bob')).toMatchObject({ tournamentId: ID, isCreator: false });
      expect(await service.find(ID, 'alice')).toMatchObject({ isCreator: true });
    });

    it('is a 404 for an unknown tournament, and for an ID that could never be one', async () => {
      expect((await rejection(service.find(tournamentId(9), 'alice'))).statusCode).toBe(404);

      repository.find = () => {
        throw new Error('should not read');
      };
      expect((await rejection(service.find('not-a-uuid', 'alice'))).statusCode).toBe(404);
    });
  });

  describe('recordResult', () => {
    const result = (top: number, bottom: number) => ({ result: { top, bottom }, expectedVersion: 1 });

    it('stores a result at the next version, and returns the bracket with the winner through', async () => {
      await seed();

      const view = await service.recordResult(ID, '0', 'alice', result(3, 1));

      expect(view.version).toBe(2);
      expect(view.rounds[1]!.matches[0]).toMatchObject({ top: 'Ann', bottom: null, state: 'waiting' });
      expect(repository.tournaments.get(ID)).toMatchObject({ results: [{ top: 3, bottom: 1 }, null, null], version: 2 });
    });

    it('completes the tournament with the final, storing the champion, and reopens it when the final is cleared', async () => {
      await seed({ results: [{ top: 3, bottom: 0 }, { top: 0, bottom: 3 }, null] });

      const finished = await service.recordResult(ID, '2', 'alice', result(1, 3));
      expect(finished).toMatchObject({ status: 'complete', champion: 'Dan' });
      expect(repository.tournaments.get(ID)).toMatchObject({ status: 'complete', champion: 'Dan' });

      const reopened = await service.recordResult(ID, '2', 'alice', { result: null, expectedVersion: 2 });
      expect(reopened).toMatchObject({ status: 'inProgress', champion: null, version: 3 });
      expect(repository.tournaments.get(ID)).not.toHaveProperty('champion');
      expect(repository.tournaments.get(ID)?.status).toBe('inProgress');
    });

    it('records a walkover', async () => {
      await seed();

      const view = await service.recordResult(ID, '1', 'alice', { result: { walkover: 'bottom' }, expectedVersion: 1 });

      expect(view.rounds[1]!.matches[0]).toMatchObject({ bottom: 'Dan' });
    });

    it('changes a result, putting the other player through, while the next match is unplayed', async () => {
      await seed({ results: [{ top: 3, bottom: 0 }, null, null] });

      const view = await service.recordResult(ID, '0', 'alice', result(2, 3));

      expect(view.rounds[1]!.matches[0]!.top).toBe('Bob');
    });

    it('is a 400 to change a result once the next match has one', async () => {
      await seed({ results: [{ top: 3, bottom: 0 }, { top: 3, bottom: 0 }, { top: 3, bottom: 0 }] });

      expect((await rejection(service.recordResult(ID, '0', 'alice', result(0, 3)))).statusCode).toBe(400);
      expect((await rejection(service.recordResult(ID, '0', 'alice', { result: null, expectedVersion: 1 }))).statusCode).toBe(
        400,
      );
    });

    it('is a 400 for a bye, a match still waiting for a player, or clearing a match with no result', async () => {
      await seed({ lines: ['Ann', null, 'Bob', 'Cat', 'Dan', null, 'Eve', null], results: Array(7).fill(null), playerCount: 5 });

      expect((await rejection(service.recordResult(ID, '0', 'alice', result(3, 0)))).statusCode).toBe(400);
      expect((await rejection(service.recordResult(ID, '4', 'alice', result(3, 0)))).statusCode).toBe(400);
      expect((await rejection(service.recordResult(ID, '1', 'alice', { result: null, expectedVersion: 1 }))).statusCode).toBe(
        400,
      );
      expect(repository.tournaments.get(ID)?.version).toBe(1);
    });

    it("is a 400 for a score that can't happen in the round's best of", async () => {
      await seed({ format: { kind: 'byRound', earlierRounds: 3, quarterFinal: 3, semiFinal: 3, final: 7 } });

      expect((await rejection(service.recordResult(ID, '0', 'alice', result(4, 0)))).statusCode).toBe(400);
      expect((await rejection(service.recordResult(ID, '0', 'alice', result(2, 2)))).statusCode).toBe(400);
      await service.recordResult(ID, '0', 'alice', result(2, 1));
      await service.recordResult(ID, '1', 'alice', { result: { top: 0, bottom: 2 }, expectedVersion: 2 });
      expect((await rejection(service.recordResult(ID, '2', 'alice', { ...result(2, 0), expectedVersion: 3 }))).statusCode).toBe(
        400,
      );
      expect(await service.recordResult(ID, '2', 'alice', { ...result(4, 3), expectedVersion: 3 })).toMatchObject({
        champion: 'Ann',
      });
    });

    it.each(['3', '-1', 'x', '01', '1.0', '', '10000', '1a', ' 1'])('is a 400 for match %j of a 4-player tournament', async (index) => {
      await seed();

      expect((await rejection(service.recordResult(ID, index, 'alice', result(3, 0)))).statusCode).toBe(400);
    });

    it("is a 403 for anyone but the creator, a 404 for an unknown tournament", async () => {
      await seed();

      expect((await rejection(service.recordResult(ID, '0', 'bob', result(3, 0)))).statusCode).toBe(403);
      expect((await rejection(service.recordResult(tournamentId(9), '0', 'alice', result(3, 0)))).statusCode).toBe(404);
    });

    it('is a 409 for a change made from an older version', async () => {
      await seed({ version: 2 });

      expect((await rejection(service.recordResult(ID, '0', 'alice', result(3, 0)))).statusCode).toBe(409);
    });

    it('is a 409 when another change lands between the read and the write', async () => {
      await seed();
      const replace = repository.replace.bind(repository);
      repository.replace = async (tournament, expected) => {
        repository.tournaments.get(ID)!.version = 2;
        return replace(tournament, expected);
      };

      expect((await rejection(service.recordResult(ID, '0', 'alice', result(3, 0)))).statusCode).toBe(409);
    });
  });

  describe('renamePlayer', () => {
    it("corrects a player's name wherever they've got to in the draw", async () => {
      await seed({ results: [{ top: 3, bottom: 0 }, null, null] });

      const view = await service.renamePlayer(ID, '0', 'alice', { name: 'Anne', expectedVersion: 1 });

      expect(view.rounds[0]!.matches[0]!.top).toBe('Anne');
      expect(view.rounds[1]!.matches[0]!.top).toBe('Anne');
      expect(view.version).toBe(2);
      expect(repository.tournaments.get(ID)?.lines).toEqual(['Anne', 'Bob', 'Cat', 'Dan']);
    });

    it('allows a change of case to the same name, and is a 400 for another player\'s name', async () => {
      await seed();

      await service.renamePlayer(ID, '0', 'alice', { name: 'ANN', expectedVersion: 1 });
      expect((await rejection(service.renamePlayer(ID, '0', 'alice', { name: 'bob', expectedVersion: 2 }))).statusCode).toBe(400);
    });

    it('is a 400 for a bye or a line beyond the draw', async () => {
      await seed({ lines: ['Ann', null, 'Bob', 'Cat', 'Dan', null, 'Eve', null], results: Array(7).fill(null), playerCount: 5 });

      expect((await rejection(service.renamePlayer(ID, '1', 'alice', { name: 'Zed', expectedVersion: 1 }))).statusCode).toBe(400);
      expect((await rejection(service.renamePlayer(ID, '8', 'alice', { name: 'Zed', expectedVersion: 1 }))).statusCode).toBe(400);
      expect(await service.renamePlayer(ID, '6', 'alice', { name: 'Zed', expectedVersion: 1 })).toBeDefined();
    });

    it('is a 403 for anyone but the creator, and a 409 from an older version', async () => {
      await seed({ version: 3 });

      expect((await rejection(service.renamePlayer(ID, '0', 'bob', { name: 'Zed', expectedVersion: 3 }))).statusCode).toBe(403);
      expect((await rejection(service.renamePlayer(ID, '0', 'alice', { name: 'Zed', expectedVersion: 2 }))).statusCode).toBe(409);
    });
  });

  describe('delete', () => {
    it("deletes the creator's tournament", async () => {
      await seed();

      await service.delete(ID, 'alice');

      expect(repository.tournaments.has(ID)).toBe(false);
      expect(repository.venueItems.get('the-crown')?.tournamentCount).toBe(0);
    });

    it("is a 403 for anyone else's, and a 404 for an unknown one", async () => {
      await seed();

      expect((await rejection(service.delete(ID, 'bob'))).statusCode).toBe(403);
      expect(repository.tournaments.has(ID)).toBe(true);
      expect((await rejection(service.delete(tournamentId(9), 'alice'))).statusCode).toBe(404);
    });
  });

  describe('lists', () => {
    async function seedMany(count: number, change: (n: number) => Partial<StoredTournament> = () => ({})): Promise<void> {
      for (let n = 1; n <= count; n++) {
        await repository.create(
          storedTournament({
            tournamentId: tournamentId(n),
            createdAt: `2026-12-01T19:${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}.000Z`,
            ...change(n),
          }),
        );
      }
    }
    const ids = (page: { tournaments: { tournamentId: string }[] }) => page.tournaments.map((t) => t.tournamentId);

    it('pages 30 at a time, and searches at most 10 pages of 500', () => {
      expect([PAGE_SIZE, SEARCH_PAGE_ITEMS, SEARCH_MAX_PAGES]).toEqual([30, 500, 10]);
    });

    it('lists every tournament newest first, with no cursor on the last page', async () => {
      await seedMany(3);

      expect(await service.list(undefined)).toEqual({
        tournaments: [3, 2, 1].map((n) => expect.objectContaining({ tournamentId: tournamentId(n) })),
        nextCursor: null,
      });
    });

    it('has no cursor on a page of exactly 30', async () => {
      await seedMany(30);

      const page = await service.list(undefined);

      expect(page.tournaments).toHaveLength(30);
      expect(page.nextCursor).toBeNull();
    });

    it('gives a cursor after 30 that carries on from the 30th', async () => {
      await seedMany(35);

      const first = await service.list(undefined);
      expect(first.tournaments).toHaveLength(30);
      expect(decodeCursor(first.nextCursor!).tournamentId).toBe(tournamentId(6));

      const second = await service.list(first.nextCursor!);
      expect(ids(second)).toEqual([5, 4, 3, 2, 1].map(tournamentId));
      expect(second.nextCursor).toBeNull();
    });

    it("lists a venue's tournaments, paged the same way", async () => {
      await seedMany(33, (n) => (n % 2 === 0 ? { venueKey: 'the-plough' } : {}));

      const page = await service.listByVenue('the-plough', undefined);
      expect(ids(page)).toEqual([32, 30, 28, 26, 24, 22, 20, 18, 16, 14, 12, 10, 8, 6, 4, 2].map(tournamentId));
      expect(page.nextCursor).toBeNull();

      await seedMany(70, (n) => ({ tournamentId: tournamentId(100 + n), venueKey: 'the-plough' }));
      const full = await service.listByVenue('the-plough', undefined);
      expect(full.tournaments).toHaveLength(30);
      expect(ids(await service.listByVenue('the-plough', full.nextCursor!))[0]).toBe(tournamentId(140));
    });

    it('is a 400 for a cursor it never handed out', async () => {
      expect((await rejection(service.list('nonsense'))).statusCode).toBe(400);
      expect((await rejection(service.listByVenue('the-crown', 'e30'))).statusCode).toBe(400);
    });

    it('searches names as normalised, newest first, reading at most 10 pages, with a cursor to carry on', async () => {
      repository = new FakeTournamentRepository(5);
      service = new TournamentService(repository, () => 0, () => NOW);
      await seedMany(60, (n) => (n % 10 === 0 ? { nameKey: 'winter-open' } : {}));

      const first = await service.search('  Winter OPEN! ', undefined);
      expect(ids(first)).toEqual([60, 50, 40, 30, 20].map(tournamentId));
      expect(repository.searchPagesRead).toBe(SEARCH_MAX_PAGES);
      expect(decodeCursor(first.nextCursor!).tournamentId).toBe(tournamentId(11));

      const second = await service.search('winter open', first.nextCursor!);
      expect(ids(second)).toEqual([tournamentId(10)]);
      expect(second.nextCursor).toBeNull();
    });

    it('stops a search at 30 matches', async () => {
      await seedMany(31);

      const page = await service.search('friday', undefined);

      expect(page.tournaments).toHaveLength(30);
      expect(decodeCursor(page.nextCursor!).tournamentId).toBe(tournamentId(2));
    });

    it.each(['a', ' a ', 'x'.repeat(41), '!!', ''])('is a 400 to search for %j', async (query) => {
      expect((await rejection(service.search(query, undefined))).statusCode).toBe(400);
    });

    it('searches for 2 to 40 characters', async () => {
      await seedMany(1, () => ({ nameKey: 'x'.repeat(40) }));
      expect(ids(await service.search('xx', undefined))).toHaveLength(1);
      expect(ids(await service.search('x'.repeat(40), undefined))).toHaveLength(1);
    });

    it('is a 400 for a search cursor it never handed out', async () => {
      expect((await rejection(service.search('friday', 'nonsense'))).statusCode).toBe(400);
    });

    it('lists every venue', async () => {
      await seed();

      expect(await service.venues()).toEqual([
        { venueKey: 'the-crown', displayName: 'The Crown', tournamentCount: 1, lastTournamentAt: '2026-12-01T19:00:00.000Z' },
      ]);
    });
  });
});

describe('cursors', () => {
  it('round-trip a key, and name nothing else', () => {
    const key = { createdAt: '2026-12-01T19:00:00.000Z', tournamentId: ID };
    const cursor = encodeCursor({ ...key, extra: 'x' } as typeof key);

    expect(decodeCursor(cursor)).toEqual(key);
    expect(JSON.parse(Buffer.from(cursor, 'base64url').toString())).toEqual(key);
  });

  it.each([
    ['not base64 JSON', 'nonsense'],
    ['an empty object', Buffer.from('{}').toString('base64url')],
    ['an empty createdAt', Buffer.from(JSON.stringify({ createdAt: '', tournamentId: ID })).toString('base64url')],
    ['an empty tournamentId', Buffer.from(JSON.stringify({ createdAt: 'x', tournamentId: '' })).toString('base64url')],
  ])('throw a 400 for %s', (_, cursor) => {
    expect(() => decodeCursor(cursor)).toThrow(HttpError);
  });
});

describe('StoredTournamentSchema', () => {
  it('reads a tournament in progress or complete, and nothing else', () => {
    expect(StoredTournamentSchema.parse(storedTournament())).toEqual(storedTournament());
    expect(StoredTournamentSchema.parse(storedTournament({ status: 'complete', champion: 'Ann' })).status).toBe('complete');
    expect(StoredTournamentSchema.safeParse({ ...storedTournament(), status: 'paused' }).success).toBe(false);
  });
});

describe('toSummary', () => {
  it('gives the fields a list shows, with no champion until there is one', () => {
    const tournament = storedTournament();
    expect(toSummary(tournament)).toEqual({
      tournamentId: tournament.tournamentId,
      name: 'Friday Knockout',
      venueKey: 'the-crown',
      venueName: 'The Crown',
      creatorName: 'Alice',
      createdAt: '2026-12-01T19:00:00.000Z',
      playerCount: 4,
      status: 'inProgress',
      champion: null,
    });
    expect(toSummary(storedTournament({ champion: 'Ann' })).champion).toBe('Ann');
  });
});

describe('request schemas', () => {
  const valid = (change: Record<string, unknown> = {}) => ({ ...createRequest(), ...change });
  const accepts = (body: unknown) => CreateTournamentRequestSchema.safeParse(body).success;
  const players = (count: number) => Array.from({ length: count }, (_, i) => `Player ${i + 1}`);

  it('accepts a tournament, trimming its names', () => {
    expect(CreateTournamentRequestSchema.parse(valid({ name: ' Cup ', venueName: ' The Crown ', players: [' Ann ', 'Bob', 'Cat', 'Dan'] })))
      .toMatchObject({ name: 'Cup', venueName: 'The Crown', players: ['Ann', 'Bob', 'Cat', 'Dan'] });
  });

  it('needs a UUID', () => {
    expect(accepts(valid({ tournamentId: 'abc' }))).toBe(false);
  });

  it('takes 4 to 512 players', () => {
    expect(accepts(valid({ players: players(3) }))).toBe(false);
    expect(accepts(valid({ players: players(4) }))).toBe(true);
    expect(accepts(valid({ players: players(512) }))).toBe(true);
    expect(accepts(valid({ players: players(513) }))).toBe(false);
  });

  it('refuses two players with the same name, ignoring case and spaces', () => {
    expect(accepts(valid({ players: ['Ann', 'Bob', 'Cat', 'ann '] }))).toBe(false);
  });

  it('compares names in lower case, so ß and ss are different names (in upper case both are SS)', () => {
    expect(accepts(valid({ players: ['Weiß', 'Weiss', 'Cat', 'Dan'] }))).toBe(true);
  });

  it('takes names of 1 to 24 printable characters, and never "Bye"', () => {
    expect(accepts(valid({ players: ['A', 'B', 'C', 'x'.repeat(24)] }))).toBe(true);
    expect(accepts(valid({ players: ['A', 'B', 'C', 'x'.repeat(25)] }))).toBe(false);
    expect(accepts(valid({ players: ['A', 'B', 'C', '  '] }))).toBe(false);
    expect(accepts(valid({ players: ['A', 'B', 'C', 'D\nE'] }))).toBe(false);
    expect(accepts(valid({ players: ['A', 'B', 'C', 'BYE'] }))).toBe(false);
    expect(accepts(valid({ players: ['A', 'B', 'C', 'Byers'] }))).toBe(true);
  });

  it('takes a tournament name of 1 to 40 printable characters', () => {
    expect(accepts(valid({ name: 'x'.repeat(40) }))).toBe(true);
    expect(accepts(valid({ name: 'x'.repeat(41) }))).toBe(false);
    expect(accepts(valid({ name: ' ' }))).toBe(false);
    expect(accepts(valid({ name: 'Cup\t1' }))).toBe(false);
  });

  it('needs a usable venue name', () => {
    expect(accepts(valid({ venueName: '??' }))).toBe(false);
  });

  it('takes odd best ofs from 1 to 31, in either format, and nothing else in them', () => {
    expect(accepts(valid({ format: { kind: 'fixed', bestOf: 1 } }))).toBe(true);
    expect(accepts(valid({ format: { kind: 'fixed', bestOf: 31 } }))).toBe(true);
    expect(accepts(valid({ format: { kind: 'fixed', bestOf: 33 } }))).toBe(false);
    expect(accepts(valid({ format: { kind: 'fixed', bestOf: -1 } }))).toBe(false);
    expect(accepts(valid({ format: { kind: 'fixed', bestOf: 4 } }))).toBe(false);
    expect(accepts(valid({ format: { kind: 'fixed', bestOf: 3.5 } }))).toBe(false);
    expect(accepts(valid({ format: { kind: 'fixed', bestOf: 3, final: 5 } }))).toBe(false);
    const byRound = { kind: 'byRound', earlierRounds: 3, quarterFinal: 5, semiFinal: 7, final: 9 };
    expect(accepts(valid({ format: byRound }))).toBe(true);
    expect(accepts(valid({ format: { ...byRound, final: 8 } }))).toBe(false);
    expect(accepts(valid({ format: { kind: 'byRound', bestOf: 3 } }))).toBe(false);
    expect(accepts(valid({ format: { kind: 'league', bestOf: 3 } }))).toBe(false);
  });

  it('takes a score, a walkover or null as a result, with a version from 1', () => {
    const accepts = (body: unknown) => RecordResultRequestSchema.safeParse(body).success;
    expect(accepts({ result: { top: 3, bottom: 0 }, expectedVersion: 1 })).toBe(true);
    expect(accepts({ result: { top: 0, bottom: 3 }, expectedVersion: 1 })).toBe(true);
    expect(accepts({ result: { top: 3, bottom: -1 }, expectedVersion: 1 })).toBe(false);
    expect(accepts({ result: { walkover: 'top' }, expectedVersion: 1 })).toBe(true);
    expect(accepts({ result: null, expectedVersion: 1 })).toBe(true);
    expect(accepts({ result: { walkover: 'left' }, expectedVersion: 1 })).toBe(false);
    expect(accepts({ result: { top: -1, bottom: 3 }, expectedVersion: 1 })).toBe(false);
    expect(accepts({ result: { top: 1.5, bottom: 3 }, expectedVersion: 1 })).toBe(false);
    expect(accepts({ result: { top: 3, bottom: 0, walkover: 'top' }, expectedVersion: 1 })).toBe(false);
    expect(accepts({ result: { top: 3, bottom: 0 }, expectedVersion: 0 })).toBe(false);
    expect(accepts({ result: { top: 3, bottom: 0 } })).toBe(false);
  });

  it('takes a valid name to rename a player', () => {
    expect(RenamePlayerRequestSchema.parse({ name: ' Anne ', expectedVersion: 2 })).toEqual({ name: 'Anne', expectedVersion: 2 });
    expect(RenamePlayerRequestSchema.safeParse({ name: 'bye', expectedVersion: 2 }).success).toBe(false);
  });
});
