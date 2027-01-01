import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashCode } from '@dartsy/shared/creation-codes';
import { HttpError } from '@dartsy/shared/http';
import { logger } from '../src/config';
import {
  BoardCountRequestSchema,
  CreateTournamentRequestSchema,
  type CreateTournamentRequest,
  DrawRequestSchema,
  EditTournamentRequestSchema,
  MoveMatchRequestSchema,
  FORGET_BUDGET_MS,
  PAGE_SIZE,
  RecordResultRequestSchema,
  RenamePlayerRequestSchema,
  StoredTournamentSchema,
  TournamentService,
  decodeCursor,
  encodeCursor,
  startOrder,
  toSummary,
} from '../src/tournament';
import type { BoardStatus, Scoring, StoredTournament } from '../src/tournament-bracket';
import { FakeTournamentRepository, fixedRng, scoringOf, storedCode, storedTournament, tournamentId, undrawnTournament } from './fakes';

const NOW = new Date('2026-12-16T20:00:00.000Z');
const ID = tournamentId(1);
const HOUR = 60 * 60 * 1000;
/** The time `hours` from now, as a tournament's start. */
const inHours = (hours: number) => new Date(NOW.getTime() + hours * HOUR).toISOString();

async function rejection(promise: Promise<unknown>): Promise<HttpError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpError) return error;
    throw error;
  }
  throw new Error('expected a rejection');
}

/** Tournament n's code: 1 to 9 can be used. */
const codeOf = (n: number) => `T-0000-0000-000${n}`;

function createRequest(change: Partial<CreateTournamentRequest> = {}): CreateTournamentRequest {
  return {
    tournamentId: ID,
    name: 'Friday Knockout',
    venueName: 'The Crown',
    startsAt: '2026-12-18T19:30:00.000Z',
    format: { kind: 'fixed', bestOf: 5 },
    players: ['Ann', 'Bob', 'Cat', 'Dan', 'Eve'],
    code: codeOf(Number((change.tournamentId ?? ID).slice(-4))),
    ...change,
  };
}

describe('TournamentService', () => {
  let repository: FakeTournamentRepository;
  let service: TournamentService;

  beforeEach(() => {
    repository = new FakeTournamentRepository();
    for (let n = 1; n <= 9; n++) repository.codes.set(hashCode(codeOf(n), 'tournament')!, storedCode());
    // The rng that keeps names in the order given: Fisher-Yates picks i at each step.
    service = new TournamentService(repository, (max) => max - 1, () => NOW);
  });

  /** Stores a tournament as the service would have made it. */
  async function seed(change: Partial<StoredTournament> = {}): Promise<StoredTournament> {
    const tournament = storedTournament({ tournamentId: ID, ...change });
    repository.store(tournament);
    return tournament;
  }

  describe('create', () => {
    it('stores the tournament for its date and time, at version 1, without a draw', async () => {
      await service.create('alice', 'Alice', createRequest());

      expect(repository.tournaments.get(ID)).toEqual({
        tournamentId: ID,
        creatorSubject: 'alice',
        creatorName: 'Alice',
        name: 'Friday Knockout',
        venueKey: 'the-crown',
        venueName: 'The Crown',
        createdAt: '2026-12-16T20:00:00.000Z',
        startsAt: '2026-12-18T19:30:00.000Z',
        format: { kind: 'fixed', bestOf: 5 },
        players: ['Ann', 'Bob', 'Cat', 'Dan', 'Eve'],
        lines: [],
        results: [],
        playerCount: 5,
        status: 'upcoming',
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
      repository.create = async () => 'idTaken';

      expect((await rejection(service.create('alice', 'Alice', createRequest()))).statusCode).toBe(409);
    });

    it('keeps a maximum and whether players can register, if it was told, and is made with no players (tournament-registration)', async () => {
      await service.create('alice', 'Alice', createRequest({ players: [], maxPlayers: 16, isRegistrationOpen: true }));
      expect(repository.tournaments.get(ID)).toMatchObject({ players: [], playerCount: 0, maxPlayers: 16, isRegistrationOpen: true });
      await service.create('alice', 'Alice', createRequest({ tournamentId: tournamentId(2) }));
      for (const absent of ['maxPlayers', 'isRegistrationOpen', 'registrations']) {
        expect(repository.tournaments.get(tournamentId(2))).not.toHaveProperty(absent);
      }
    });

    it('dates the tournament by the system clock by default', async () => {
      const before = Date.now();
      await new TournamentService(repository, () => 0).create('alice', 'Alice', createRequest({ startsAt: new Date().toISOString() }));

      const createdAt = Date.parse(repository.tournaments.get(ID)!.createdAt);
      expect(createdAt).toBeGreaterThanOrEqual(before);
      expect(createdAt).toBeLessThanOrEqual(Date.now());
    });

    it('takes a start from 24 hours ago to 367 days ahead, to the millisecond', async () => {
      const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
      const create = (n: number, startsAt: string) => service.create('alice', 'Alice', createRequest({ tournamentId: tournamentId(n), startsAt }));

      await create(1, at(-24 * HOUR));
      await create(2, at(367 * 24 * HOUR));
      expect((await rejection(create(3, at(-24 * HOUR - 1)))).statusCode).toBe(400);
      expect((await rejection(create(4, at(367 * 24 * HOUR + 1)))).statusCode).toBe(400);
      expect([...repository.tournaments.keys()]).toEqual([1, 2].map(tournamentId));
    });

    it('returns the tournament as its creator sees it', async () => {
      const view = await service.create('alice', 'Alice', createRequest());

      expect(view).toMatchObject({ tournamentId: ID, isCreator: true, version: 1, status: 'upcoming', champion: null });
      expect(view.players).toEqual(['Ann', 'Bob', 'Cat', 'Dan', 'Eve']);
      expect(view.rounds).toEqual([]);
    });

    it("files it under an existing venue's first spelling", async () => {
      await seed({ tournamentId: tournamentId(2), venueName: 'The Rose & Crown', venueKey: 'the-rose-and-crown' });

      const view = await service.create('alice', 'Alice', createRequest({ venueName: 'the rose and crown' }));

      expect(view).toMatchObject({ venueKey: 'the-rose-and-crown', venueName: 'The Rose & Crown' });
      expect(repository.venueItems.get('the-rose-and-crown')?.tournamentCount).toBe(2);
    });

    it('returns the stored tournament for a resend, even one that arrives after the draw', async () => {
      await service.create('alice', 'Alice', createRequest());
      const drawn = await service.draw(ID, 'alice', { expectedVersion: 1 });
      service = new TournamentService(repository, () => 0, () => new Date('2026-12-17T00:00:00.000Z'));

      const again = await service.create('alice', 'Alice', createRequest());

      expect(again).toEqual(drawn);
      expect(repository.venueItems.get('the-crown')?.tournamentCount).toBe(1);
    });

    it('needs a code that can be used, and uses it once (creation-codes, D1)', async () => {
      const refused = async (code: string) =>
        (await rejection(service.create('alice', 'Alice', createRequest({ tournamentId: tournamentId(2), code })))).statusCode;

      expect(await refused('L-0000-0000-0001')).toBe(403);
      expect(await refused('T-0000-0000-00ZZ')).toBe(403);
      expect(repository.tournaments.size).toBe(0);
      await service.create('alice', 'Alice', createRequest());
      expect(await refused(codeOf(1))).toBe(403);
      expect([...repository.tournaments.keys()]).toEqual([ID]);
    });

    it("never looks for something that can't be a code", async () => {
      repository.create = repository.findCode = () => {
        throw new Error('should not ask');
      };

      expect((await rejection(service.create('alice', 'Alice', createRequest({ code: 'please' })))).statusCode).toBe(403);
      expect((await rejection(service.checkCode({ code: 'please' }))).statusCode).toBe(404);
    });

    it('says whether a code can be used, without using it (creation-codes, D11)', async () => {
      await service.checkCode({ code: 't 0000 0000 0001' });
      await service.checkCode({ code: codeOf(1) });

      repository.codes.set(hashCode(codeOf(1), 'tournament')!, storedCode({ validUntil: NOW.toISOString() }));
      for (const code of [codeOf(1), 'T-0000-0000-00ZZ', 'L-0000-0000-0002', '']) {
        expect((await rejection(service.checkCode({ code }))).statusCode, code).toBe(404);
      }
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

  describe('edit', () => {
    const change = { startsAt: inHours(50), players: ['Ann', 'Bob', 'Cat', 'Fay', 'Gus', 'Hal'], expectedVersion: 1 };

    it('replaces the start and the players before the draw, at the next version, and nothing else', async () => {
      const before = undrawnTournament({ tournamentId: ID });
      await seed(before);

      const view = await service.edit(ID, 'alice', change);

      expect(view).toMatchObject({ startsAt: inHours(50), players: change.players, playerCount: 6, status: 'upcoming', version: 2 });
      expect(repository.tournaments.get(ID)).toEqual({
        ...before,
        startsAt: inHours(50),
        players: change.players,
        playerCount: 6,
        version: 2,
      });
    });

    it('is a 400 once the draw has been made', async () => {
      await seed();

      expect((await rejection(service.edit(ID, 'alice', change))).statusCode).toBe(400);
      expect(repository.tournaments.get(ID)).toEqual(storedTournament());
    });

    it('keeps the players unless it has others, and changes the maximum, but to no fewer than there are', async () => {
      await seed(undrawnTournament({ maxPlayers: 8 }));
      const edit = (more: object, expectedVersion: number) => service.edit(ID, 'alice', { startsAt: inHours(50), ...more, expectedVersion });
      await edit({}, 1);
      expect(repository.tournaments.get(ID)).toMatchObject({ players: ['Ann', 'Bob', 'Cat', 'Dan'], maxPlayers: 8 });
      await edit({ maxPlayers: 5 }, 2);
      expect((await rejection(edit({ players: ['A', 'B', 'C', 'D', 'E', 'F'] }, 3))).statusCode).toBe(400);
      await edit({ players: ['A', 'B', 'C', 'D', 'E'] }, 3);
      expect((await rejection(edit({ maxPlayers: 4 }, 4))).statusCode).toBe(400);
      expect(repository.tournaments.get(ID)).toMatchObject({ playerCount: 5, maxPlayers: 5 });
    });

    it("can't replace the players once any have registered", async () => {
      const registrations = [{ registrationId: 'r', subject: 's', name: 'Zoe', state: 'registered' as const }];
      await seed(undrawnTournament({ registrations }));
      expect((await rejection(service.edit(ID, 'alice', change))).statusCode).toBe(400);
      expect(await service.edit(ID, 'alice', { startsAt: inHours(50), expectedVersion: 1 })).toMatchObject({ playerCount: 5 });
      expect(repository.tournaments.get(ID)).not.toHaveProperty('maxPlayers');
      await seed(undrawnTournament({ registrations: [] }));
      expect(await service.edit(ID, 'alice', change)).toMatchObject({ playerCount: 6 });
    });

    it("is a 400 for a new start out of range, but keeps one that's passed", async () => {
      const passed = inHours(-100);
      await seed(undrawnTournament({ startsAt: passed }));

      expect((await rejection(service.edit(ID, 'alice', { ...change, startsAt: inHours(-99) }))).statusCode).toBe(400);
      expect(await service.edit(ID, 'alice', { ...change, startsAt: passed })).toMatchObject({ startsAt: passed, playerCount: 6 });
    });

    it('is a 403 for anyone but the creator, and a 409 from an older version', async () => {
      await seed(undrawnTournament({ version: 2 }));

      expect((await rejection(service.edit(ID, 'bob', { ...change, expectedVersion: 2 }))).statusCode).toBe(403);
      expect((await rejection(service.edit(ID, 'alice', change))).statusCode).toBe(409);
    });
  });

  describe('draw', () => {
    it('puts every player in the bracket once, with byes, and starts the tournament', async () => {
      await seed(undrawnTournament({ players: ['Ann', 'Bob', 'Cat', 'Dan', 'Eve'] }));

      const view = await service.draw(ID, 'alice', { expectedVersion: 1 });

      expect(view).toMatchObject({ status: 'inProgress', players: [], playerCount: 5, version: 2 });
      expect(view.rounds.map((round) => round.name)).toEqual(['Quarter-finals', 'Semi-finals', 'Final']);
      const stored = repository.tournaments.get(ID)!;
      expect(stored.lines).toEqual(['Ann', null, 'Bob', 'Cat', 'Dan', null, 'Eve', null]);
      expect(stored.results).toEqual([null, null, null, null, null, null, null]);
      expect(stored).not.toHaveProperty('players');
      expect(stored.status).toBe('inProgress');
    });

    it('needs 4 players confirmed, and leaves out and forgets everyone who only registered (tournament-registration, D22, D23)', async () => {
      const registered = (name: string, state: 'registered' | 'confirmed' | 'reserve') => ({ registrationId: name, subject: name, name, state });
      const registrations = [registered('Ann', 'confirmed'), registered('Eve', 'registered'), registered('Fay', 'reserve')];
      await seed(undrawnTournament({ players: ['Ann', 'Bob', 'Cat'], registrations }));
      expect((await rejection(service.draw(ID, 'alice', { expectedVersion: 1 }))).statusCode).toBe(400);

      await seed(undrawnTournament({ registrations, playerCount: 5, maxPlayers: 5, isRegistrationOpen: true }));
      expect(await service.draw(ID, 'alice', { expectedVersion: 1 })).toMatchObject({ playerCount: 4, registration: null });
      const stored = repository.tournaments.get(ID)!;
      expect(stored.lines).toEqual(['Ann', 'Bob', 'Cat', 'Dan']);
      for (const gone of ['players', 'registrations', 'maxPlayers', 'isRegistrationOpen']) expect(stored).not.toHaveProperty(gone);
    });

    it('draws with the rng it was given', async () => {
      service = new TournamentService(repository, fixedRng(1, 0, 1), () => NOW);
      await seed(undrawnTournament());

      await service.draw(ID, 'alice', { expectedVersion: 1 });

      expect(repository.tournaments.get(ID)?.lines).toEqual(['Cat', 'Dan', 'Ann', 'Bob']);
    });

    it('can be made long before the start, or after it', async () => {
      await seed(undrawnTournament({ startsAt: inHours(1000) }));
      await seed(undrawnTournament({ tournamentId: tournamentId(2), startsAt: inHours(-1000) }));

      expect(await service.draw(ID, 'alice', { expectedVersion: 1 })).toMatchObject({ status: 'inProgress' });
      expect(await service.draw(tournamentId(2), 'alice', { expectedVersion: 1 })).toMatchObject({ status: 'inProgress' });
    });

    it('is made once: a resend is a 409, a second draw a 400, and the first is kept', async () => {
      await seed(undrawnTournament());
      await service.draw(ID, 'alice', { expectedVersion: 1 });
      service = new TournamentService(repository, () => 0, () => NOW);

      expect((await rejection(service.draw(ID, 'alice', { expectedVersion: 1 }))).statusCode).toBe(409);
      expect((await rejection(service.draw(ID, 'alice', { expectedVersion: 2 }))).statusCode).toBe(400);
      expect(repository.tournaments.get(ID)).toMatchObject({ lines: ['Ann', 'Bob', 'Cat', 'Dan'], version: 2 });
    });

    it('is made by only one of two devices at once', async () => {
      await seed(undrawnTournament());

      const draws = await Promise.allSettled([1, 2].map(() => service.draw(ID, 'alice', { expectedVersion: 1 })));

      expect(draws.map((draw) => draw.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(draws.find((draw) => draw.status === 'rejected')!.reason.statusCode).toBe(409);
      expect(repository.tournaments.get(ID)?.version).toBe(2);
    });

    it('is a 403 for anyone but the creator, and a 404 for an unknown tournament', async () => {
      await seed(undrawnTournament());

      expect((await rejection(service.draw(ID, 'bob', { expectedVersion: 1 }))).statusCode).toBe(403);
      expect((await rejection(service.draw(tournamentId(9), 'alice', { expectedVersion: 1 }))).statusCode).toBe(404);
    });
  });

  it('is a 400 to enter a result or rename by line before the draw', async () => {
    await seed(undrawnTournament());

    expect((await rejection(service.recordResult(ID, '0', 'alice', { result: { walkover: 'top' }, expectedVersion: 1 }))).statusCode).toBe(400);
    expect((await rejection(service.renamePlayer(ID, '0', 'alice', { name: 'Zed', expectedVersion: 1 }))).statusCode).toBe(400);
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

  describe('forgetPlayer', () => {
    const forgotten = { creatorSubject: 'deleted', creatorName: 'Deleted player' };

    it("takes the creator's name and account off all their tournaments, changing nothing else", async () => {
      const first = await seed({ version: 4 });
      const second = await seed({ tournamentId: tournamentId(2) });
      const bobs = await seed({ tournamentId: tournamentId(3), creatorSubject: 'bob', creatorName: 'Bob' });

      expect(await service.forgetPlayer('alice')).toBe(true);

      expect([...repository.tournaments.values()]).toEqual([
        { ...first, ...forgotten, version: 5 },
        { ...second, ...forgotten, version: second.version + 1 },
        bobs,
      ]);
      expect(repository.finds.every(({ consistent }) => consistent)).toBe(true);
      expect((await rejection(service.delete(ID, 'alice'))).statusCode).toBe(403);
    });

    it('tries again when the tournament is changed meanwhile, but not for ever', async () => {
      await seed();
      const replace = repository.replace.bind(repository);
      let losses = 2;
      repository.replace = async (...args) => (losses-- > 0 ? false : replace(...args));

      expect(await service.forgetPlayer('alice')).toBe(true);
      expect(repository.tournaments.get(ID)).toMatchObject(forgotten);

      await seed();
      losses = 3;
      expect((await rejection(service.forgetPlayer('alice'))).statusCode).toBe(409);
    });

    it("passes over one the index still has, that's deleted or already done", async () => {
      const done = await seed({ creatorSubject: 'deleted', creatorName: 'Deleted player' });
      repository.findIdsByCreator = async () => [ID, tournamentId(9)];

      expect(await service.forgetPlayer('alice')).toBe(true);
      expect([...repository.tournaments.values()]).toEqual([done]);
    });

    it('takes them off the tournaments they only help to run too, changing nothing else (group-tournaments, D58)', async () => {
      const [alice, caz] = ['alice', 'caz'].map((subject) => ({ adminId: `a-${subject}`, subject, name: subject }));
      const helped = await seed({ creatorSubject: 'bob', creatorName: 'Bob', administrators: [alice!, caz!], version: 4 });
      repository.administrations.add(`alice ${ID}`).add(`caz ${ID}`);
      const replace = repository.replace.bind(repository);
      let losses = 2;
      repository.replace = async (...args) => (losses-- > 0 ? false : replace(...args));

      expect(await service.forgetPlayer('alice')).toBe(true);

      expect(repository.tournaments.get(ID)).toEqual({ ...helped, administrators: [caz], version: 5 });
      expect([...repository.administrations]).toEqual([`caz ${ID}`]);
      expect(repository.finds.every(({ consistent }) => consistent)).toBe(true);
      losses = 3;
      expect((await rejection(service.forgetPlayer('caz'))).statusCode).toBe(409);
    });

    it("clears up a note that they help to run a tournament that's gone, or that they don't", async () => {
      const bobs = await seed({ creatorSubject: 'bob', creatorName: 'Bob' });
      repository.administrations.add(`alice ${ID}`).add(`alice ${tournamentId(9)}`);

      expect(await service.forgetPlayer('alice')).toBe(true);

      expect([...repository.administrations]).toEqual([]);
      expect([...repository.tournaments.values()]).toEqual([bobs]);
    });

    it('takes them off what they registered for, whoever is waiting moving up, and keeps the name of one confirmed (tournament-registration, D37)', async () => {
      const one = (subject: string, state: 'registered' | 'confirmed' | 'reserve') => ({ registrationId: subject, subject, name: subject, state });
      const registrations = [one('ann', 'registered'), one('bob', 'registered'), one('caz', 'confirmed'), one('dee', 'reserve')];
      const before = await seed(undrawnTournament({ players: ['caz', 'Zoe'], maxPlayers: 4, registrations, playerCount: 4 }));
      for (const who of ['ann', 'caz']) repository.registrants.add(`${who} ${ID}`).add(`${who} ${tournamentId(9)}`);

      expect(await service.forgetPlayer('ann')).toBe(true);
      expect(repository.tournaments.get(ID)).toEqual({
        ...before, registrations: [registrations[1], registrations[2], one('dee', 'registered')], sameSince: 1, version: 2,
      });
      expect(await service.forgetPlayer('caz')).toBe(true);
      expect(repository.tournaments.get(ID)).toMatchObject({ players: ['caz', 'Zoe'], registrations: [{ name: 'bob' }, { name: 'dee' }], version: 3 });
      expect([...repository.registrants]).toEqual([]);
      expect(repository.finds.every(({ consistent }) => consistent)).toBe(true);
    });

    it('stops when its time is up, and carries on when asked again', async () => {
      for (const n of [1, 2, 3]) await seed({ tournamentId: tournamentId(n) });
      let now = 0;
      const find = repository.find.bind(repository);
      repository.find = async (...args) => {
        now += FORGET_BUDGET_MS / 2;
        return find(...args);
      };
      service = new TournamentService(repository, (max) => max - 1, () => new Date(now));

      expect(await service.forgetPlayer('alice')).toBe(false);
      expect(await repository.findIdsByCreator('alice')).toEqual([tournamentId(3)]);
      expect(await service.forgetPlayer('alice')).toBe(true);
      expect(await repository.findIdsByCreator('alice')).toEqual([]);
    });
  });

  describe('scored on boards', () => {
    const EIGHT = { lines: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], results: Array(7).fill(null), playerCount: 8 };
    const waiting = (board: number) => ({ board, state: 'waiting' as const });
    const live = (board: number, attempt = 3) => ({ board, state: 'live' as const, attempt });
    const scored = (scoring: Partial<Scoring> = {}, change: Partial<StoredTournament> = {}) =>
      seed({ ...EIGHT, scoring: scoringOf(scoring), ...change });
    const stored = () => repository.tournaments.get(ID)!;
    const win = { top: 3, bottom: 0 };
    const events = () => vi.mocked(logger.info).mock.calls.map(([, fields]) => (fields as { event: string }).event);

    beforeEach(() => {
      vi.spyOn(logger, 'info');
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const board = (n: number, live: BoardStatus['live'] = null): BoardStatus =>
      ({ board: n, paired: true, pairedAt: inHours(-1), lastSeenAt: inHours(0), live });

    it('is created with its boards empty, and stays draw only without scoring', async () => {
      const view = await service.create('alice', 'Alice', createRequest({ scoring: { startingScore: 301, boardCount: 3 } }));
      await service.create('alice', 'Alice', createRequest({ tournamentId: tournamentId(2) }));

      expect(stored().scoring).toEqual({ startingScore: 301, boardCount: 3, schedule: {}, held: [], scored: [], corrected: [] });
      expect(view.scoring).toEqual({ startingScore: 301, boardCount: 3, liveViewing: false });
      expect(repository.tournaments.get(tournamentId(2))).not.toHaveProperty('scoring');
    });

    it("is created with live viewing by anyone with a code, and says so in everyone's view (tournament-live-viewing, D4)", async () => {
      const liveViewing = { startingScore: 501, boardCount: 2, liveViewing: true } as const;
      const view = await service.create('alice', 'Alice', createRequest({ scoring: liveViewing }));

      expect(stored().scoring).toEqual({ ...liveViewing, schedule: {}, held: [], scored: [], corrected: [] });
      expect(view.scoring).toEqual(liveViewing);
      expect((await service.find(ID, 'bob')).scoring).toEqual(liveViewing);
    });

    it('puts the first matches on the boards with the draw, and the next ready one on when a result frees a board', async () => {
      await service.create('alice', 'Alice', createRequest({ players: EIGHT.lines, scoring: { startingScore: 501, boardCount: 2 } }));

      await service.draw(ID, 'alice', { expectedVersion: 1 });
      expect(stored().scoring!.schedule).toEqual({ 0: waiting(1), 1: waiting(2) });
      await service.recordResult(ID, '0', 'alice', { result: { walkover: 'top' }, expectedVersion: 2 });
      expect(stored().scoring!.schedule).toEqual({ 1: waiting(2), 2: waiting(1) });
    });

    it('never schedules a draw-only tournament', async () => {
      await seed();

      await service.recordResult(ID, '0', 'alice', { result: win, expectedVersion: 1 });

      expect(stored()).not.toHaveProperty('scoring');
    });

    it('is a 400 to change the result of a live match, or of one whose winner is playing', async () => {
      await scored({ schedule: { 2: live(1), 4: live(2) } }, { results: [win, win, null, null, null, null, null] });

      for (const index of ['0', '1', '2']) {
        expect((await rejection(service.recordResult(ID, index, 'alice', { result: { top: 0, bottom: 3 }, expectedVersion: 1 }))).statusCode).toBe(400);
      }
      await service.recordResult(ID, '3', 'alice', { result: win, expectedVersion: 1 });
      expect(stored().results[3]).toEqual(win);
    });

    it("deletes a board-scored match's stats when its result is corrected, and only then", async () => {
      await scored({ scored: [0, 1] }, { results: [win, win, null, null, null, null, null] });
      repository.matchScores.set(ID, [0, 1]);

      await service.recordResult(ID, '0', 'alice', { result: win, expectedVersion: 1 });
      await service.recordResult(ID, '2', 'alice', { result: win, expectedVersion: 2 });
      expect(repository.matchScores.get(ID)).toEqual([0, 1]);
      const view = await service.recordResult(ID, '0', 'alice', { result: { top: 1, bottom: 3 }, expectedVersion: 3 });

      expect(repository.matchScores.get(ID)).toEqual([1]);
      expect(stored().scoring).toMatchObject({ scored: [1], corrected: [0] });
      expect(view.rounds[0]!.matches[0]).toMatchObject({ corrected: true, hasStats: false });
    });

    it('opens and closes boards at any time until the tournament is complete', async () => {
      await scored({ schedule: { 0: waiting(1), 1: live(2) } });

      const more = await service.setBoardCount(ID, 'alice', { boardCount: 4, expectedVersion: 1 });
      expect(more.scoring!.boardCount).toBe(4);
      expect(stored().scoring!.schedule).toEqual({ 0: waiting(1), 1: live(2), 2: waiting(3), 3: waiting(4) });
      await service.setBoardCount(ID, 'alice', { boardCount: 1, expectedVersion: 2 });
      expect(stored().scoring!.schedule).toEqual({ 0: waiting(1), 1: live(2) });

      const complete = { tournamentId: tournamentId(2), status: 'complete' as const, champion: 'Ann', results: [win, win, win] };
      repository.store(storedTournament({ ...complete, scoring: scoringOf() }));
      expect((await rejection(service.setBoardCount(tournamentId(2), 'alice', { boardCount: 1, expectedVersion: 1 }))).statusCode).toBe(400);
    });

    it('changes the number of boards before the draw', async () => {
      await seed(undrawnTournament({ scoring: scoringOf() }));

      expect((await service.setBoardCount(ID, 'alice', { boardCount: 8, expectedVersion: 1 })).scoring!.boardCount).toBe(8);
    });

    it('holds a waiting match, its board going to the next, and releases it', async () => {
      await scored({ boardCount: 1, schedule: { 0: waiting(1) } });
      repository.matchScores.set(ID, [0]);

      const view = await service.moveMatch(ID, '0', 'alice', { to: 'hold', expectedVersion: 1 });
      expect(view.rounds[0]!.matches.map((match) => match.schedule)).toEqual([{ state: 'held' }, { state: 'waiting', board: 1 }, null, null]);
      // Only a live match has scores to throw away.
      expect(repository.matchScores.get(ID)).toEqual([0]);
      expect(events()).not.toContain('board_match_abandoned');
      await service.moveMatch(ID, '0', 'alice', { to: 'queue', expectedVersion: 2 });
      expect(stored().scoring).toMatchObject({ held: [], schedule: { 1: waiting(1) } });
    });

    it("abandons a live match: held, its scores gone, and its board's too", async () => {
      await scored({ schedule: { 0: live(1), 1: live(2) } });
      const legs = { top: 1, bottom: 0 };
      repository.matchScores.set(ID, [0, 1]);
      repository.boardItems.set(ID, [board(1, { matchIndex: 0, attempt: 3, legs }), board(2, { matchIndex: 1, attempt: 3, legs })]);

      const view = await service.moveMatch(ID, '0', 'alice', { to: 'hold', expectedVersion: 1 });

      expect(stored().scoring).toMatchObject({ held: [0], schedule: { 1: live(2), 2: waiting(1) } });
      expect(events()).toContain('board_match_abandoned');
      expect(repository.matchScores.get(ID)).toEqual([1]);
      expect(repository.boardItems.get(ID)!.map((item) => item.live === null)).toEqual([true, false]);
      expect(view.rounds[0]!.matches[1]!.schedule).toEqual({ state: 'live', board: 2, legs });
    });

    it("is a 400 to move a match that isn't ready, or to somewhere it can't go", async () => {
      await scored({ schedule: { 1: live(2) } }, { results: [win, null, null, null, null, null, null] });
      const move = async (index: string, to: 'queue' | 'hold' | { board: number }) =>
        (await rejection(service.moveMatch(ID, index, 'alice', { to, expectedVersion: 1 }))).statusCode;

      expect(await move('0', 'hold')).toBe(400);
      expect(await move('4', 'hold')).toBe(400);
      expect(await move('7', 'hold')).toBe(400);
      expect(await move('2', { board: 2 })).toBe(400);
      expect(stored().version).toBe(1);
    });

    it('is a 400 to run boards on a draw-only tournament', async () => {
      await seed();

      expect((await rejection(service.setBoardCount(ID, 'alice', { boardCount: 2, expectedVersion: 1 }))).statusCode).toBe(400);
      expect((await rejection(service.moveMatch(ID, '0', 'alice', { to: 'hold', expectedVersion: 1 }))).statusCode).toBe(400);
    });

    it('is a 403 for anyone but the creator, and a 409 from an older version', async () => {
      await scored();
      const count = (expectedVersion: number) => ({ boardCount: 2, expectedVersion });
      const hold = (expectedVersion: number) => ({ to: 'hold' as const, expectedVersion });

      expect((await rejection(service.setBoardCount(ID, 'bob', count(1)))).statusCode).toBe(403);
      expect((await rejection(service.moveMatch(ID, '0', 'bob', hold(1)))).statusCode).toBe(403);
      expect((await rejection(service.setBoardCount(ID, 'alice', count(2)))).statusCode).toBe(409);
      expect((await rejection(service.moveMatch(ID, '0', 'alice', hold(2)))).statusCode).toBe(409);
    });

    it("reads the boards only for the creator, or for a live match's legs", async () => {
      await scored({ schedule: { 0: waiting(1) } });
      await service.find(ID, 'bob');
      expect(repository.boardReads).toEqual([]);
      repository.boardItems.set(ID, [board(1)]);
      expect((await service.find(ID, 'alice')).boards!.map(({ paired }) => paired)).toEqual([true, false]);
      expect(repository.boardReads).toEqual([ID]);

      stored().scoring!.schedule = { 0: waiting(1), 1: live(2) };
      await service.find(ID, 'bob');
      expect(repository.boardReads).toEqual([ID, ID]);

      repository.store(storedTournament({ tournamentId: tournamentId(2) }));
      await service.find(tournamentId(2), 'alice');
      expect(repository.boardReads).toEqual([ID, ID]);
    });

    it('deletes the boards and scores before the tournament, so a failed delete can be sent again', async () => {
      await scored();
      repository.matchScores.set(ID, [0]);
      repository.deleteScores = async () => {
        throw new Error('no throughput');
      };
      await expect(service.delete(ID, 'alice')).rejects.toThrow('no throughput');
      expect(repository.tournaments.has(ID)).toBe(true);
      repository.deleteScores = FakeTournamentRepository.prototype.deleteScores;

      await service.delete(ID, 'alice');

      expect(repository.matchScores.has(ID)).toBe(false);
      expect(repository.tournaments.has(ID)).toBe(false);
    });

    it('has no scores to delete with a draw-only tournament', async () => {
      await seed();
      repository.deleteScores = async () => {
        throw new Error('should not be called');
      };

      await service.delete(ID, 'alice');

      expect(repository.tournaments.has(ID)).toBe(false);
    });
  });

  describe('reads', () => {
    const consistency = () => repository.finds.map((read) => read.consistent);

    it('views a tournament with an eventually consistent read: half the cost, and a moment behind at most', async () => {
      await seed();

      await service.find(ID, 'bob');

      expect(repository.finds).toEqual([{ tournamentId: ID, consistent: false }]);
    });

    it('reads strongly before any change, so a save just after another sees its version', async () => {
      await seed(undrawnTournament());

      await service.edit(ID, 'alice', { startsAt: inHours(1), players: ['Ann', 'Bob', 'Cat', 'Dan'], expectedVersion: 1 });
      await service.draw(ID, 'alice', { expectedVersion: 2 });
      await service.recordResult(ID, '0', 'alice', { result: { top: 3, bottom: 0 }, expectedVersion: 3 });
      await service.renamePlayer(ID, '0', 'alice', { name: 'Anne', expectedVersion: 4 });

      expect(consistency()).toEqual([true, true, true, true]);
    });

    it('reads strongly to answer a resent create, which it has only just written', async () => {
      await service.create('alice', 'Alice', createRequest());

      await service.create('alice', 'Alice', createRequest());

      // The first create reads nothing back: only the resend reads, to see whose tournament the ID is.
      expect(consistency()).toEqual([true]);
    });

    it('deletes after a strongly consistent read, so that it knows everyone who helps to run it', async () => {
      await seed();

      await service.delete(ID, 'alice');

      expect(consistency()).toEqual([true]);
    });
  });

  describe('lists', () => {
    const numbers = (page: { tournaments: { tournamentId: string }[] }) => page.tournaments.map((t) => Number(t.tournamentId.slice(-12)));
    /** Stores tournament n, with a start. */
    const drawn = (n: number, startsAt: string, change: Partial<StoredTournament> = {}) =>
      repository.store(storedTournament({ tournamentId: tournamentId(n), startsAt, ...change }));
    const undrawn = (n: number, startsAt: string) => repository.store(undrawnTournament({ tournamentId: tournamentId(n), startsAt }));
    const finished = (n: number, startsAt: string) => drawn(n, startsAt, { status: 'complete', champion: 'Ann' });
    /** Every page of a list, following the cursors. */
    async function allPages(load: (cursor: string | undefined) => ReturnType<TournamentService['list']>): Promise<number[][]> {
      const pages: number[][] = [];
      let cursor: string | undefined;
      do {
        const found = await load(cursor);
        pages.push(numbers(found));
        cursor = found.nextCursor ?? undefined;
      } while (cursor !== undefined);
      return pages;
    }
    const countTo = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

    it('pages 30 at a time', () => {
      expect(PAGE_SIZE).toBe(30);
    });

    it('puts each tournament in its tab: by its status, and whether its start has come', async () => {
      await undrawn(1, inHours(5));
      await undrawn(2, inHours(-5));
      await drawn(3, inHours(5));
      await drawn(4, inHours(-5));
      await finished(5, inHours(-5));
      await finished(6, inHours(5));

      expect(numbers(await service.list('live', undefined))).toEqual([4]);
      expect(numbers(await service.list('upcoming', undefined))).toEqual([2, 1, 3]);
      expect(numbers(await service.list('results', undefined))).toEqual([6, 5]);
    });

    it('moves a drawn tournament from Upcoming to Live at the moment it starts', async () => {
      await drawn(1, inHours(0));
      await drawn(2, new Date(NOW.getTime() + 1).toISOString());

      expect(numbers(await service.list('live', undefined))).toEqual([1]);
      expect(numbers(await service.list('upcoming', undefined))).toEqual([2]);
    });

    it("drops an undrawn tournament from Upcoming 24 hours after its start, but not from its venue's page", async () => {
      await undrawn(1, new Date(NOW.getTime() - 24 * HOUR).toISOString());
      await undrawn(2, new Date(NOW.getTime() - 24 * HOUR + 1).toISOString());

      expect(numbers(await service.list('upcoming', undefined))).toEqual([2]);
      expect(numbers(await service.list('live', undefined))).toEqual([]);
      expect(numbers(await service.listByVenue('the-crown', undefined))).toEqual([2, 1]);
    });

    it('lists Live and Results latest start first, and Upcoming soonest first', async () => {
      for (const n of [2, 1, 3]) {
        await drawn(n, inHours(-n));
        await finished(10 + n, inHours(-n));
        await (n === 2 ? drawn(20 + n, inHours(n)) : undrawn(20 + n, inHours(n)));
      }

      expect(numbers(await service.list('live', undefined))).toEqual([1, 2, 3]);
      expect(numbers(await service.list('results', undefined))).toEqual([11, 12, 13]);
      expect(numbers(await service.list('upcoming', undefined))).toEqual([21, 22, 23]);
    });

    it('follows a tournament through the tabs: drawn, finished, and back when the final is cleared', async () => {
      await undrawn(1, inHours(-1));
      const tabs = async () => {
        const found = await Promise.all(['live', 'upcoming', 'results'].map((tab) => service.list(tab, undefined)));
        return found.map((page) => page.tournaments.length);
      };
      expect(await tabs()).toEqual([0, 1, 0]);

      await service.draw(ID, 'alice', { expectedVersion: 1 });
      expect(await tabs()).toEqual([1, 0, 0]);

      for (const index of [0, 1, 2]) {
        await service.recordResult(ID, String(index), 'alice', { result: { walkover: 'top' }, expectedVersion: index + 2 });
      }
      expect(await tabs()).toEqual([0, 0, 1]);

      await service.recordResult(ID, '2', 'alice', { result: null, expectedVersion: 5 });
      expect(await tabs()).toEqual([1, 0, 0]);
    });

    it.each(['live', 'results'])('pages %s from where the last page ended, with no cursor on the last', async (tab) => {
      for (const n of countTo(35)) await (tab === 'live' ? drawn : finished)(n, inHours(-n));

      const first = await service.list(tab, undefined);
      expect(decodeCursor(first.nextCursor!)).toEqual({ startsAt: inHours(-30), tournamentId: tournamentId(30) });
      expect(await allPages((cursor) => service.list(tab, cursor))).toEqual([countTo(30), [31, 32, 33, 34, 35]]);
    });

    it('has no cursor on a page of exactly 30', async () => {
      for (const n of countTo(30)) await finished(n, inHours(-n));

      expect(await allPages((cursor) => service.list('results', cursor))).toEqual([countTo(30)]);
    });

    it("pages across Upcoming's two queries with none missed or repeated", async () => {
      for (const n of countTo(70)) await (n % 3 === 0 ? drawn : undrawn)(n, inHours(n));

      expect((await allPages((cursor) => service.list('upcoming', cursor))).flat()).toEqual(countTo(70));
    });

    it('pages Upcoming across tournaments that all start at the same time', async () => {
      for (const n of countTo(70)) await (n % 2 === 0 ? drawn : undrawn)(n, inHours(3));

      const pages = await allPages((cursor) => service.list('upcoming', cursor));
      expect(pages.map((page) => page.length)).toEqual([30, 30, 10]);
      expect(pages.flat()).toEqual(countTo(70));
    });

    it('pages Upcoming after an undrawn tournament whose start has passed, without listing a live one', async () => {
      for (const n of countTo(30)) await undrawn(n, inHours(-2));
      await drawn(31, inHours(-1));
      await drawn(32, inHours(1));

      expect(await allPages((cursor) => service.list('upcoming', cursor))).toEqual([countTo(30), [32]]);
    });

    it("lists a venue's tournaments of every kind, latest start first, paged the same way", async () => {
      await undrawn(1, inHours(5));
      await finished(2, inHours(-5));
      await drawn(3, inHours(1));
      await drawn(4, inHours(2), { venueKey: 'the-plough' });
      expect(numbers(await service.listByVenue('the-crown', undefined))).toEqual([1, 3, 2]);
      expect(await service.listByVenue('nowhere', undefined)).toEqual({ tournaments: [], nextCursor: null });

      for (const n of countTo(33)) await drawn(100 + n, inHours(-n), { venueKey: 'the-bell' });
      const pages = await allPages((cursor) => service.listByVenue('the-bell', cursor));
      expect(pages.map((page) => page.length)).toEqual([30, 3]);
      expect(pages.flat()).toEqual(countTo(33).map((n) => 100 + n));
    });

    it.each([undefined, '', 'all', 'Live'])('is a 400 for tab %j', async (tab) => {
      expect((await rejection(service.list(tab, undefined))).statusCode).toBe(400);
    });

    it('is a 400 for a cursor it never handed out', async () => {
      expect((await rejection(service.list('live', 'nonsense'))).statusCode).toBe(400);
      expect((await rejection(service.listByVenue('the-crown', 'e30'))).statusCode).toBe(400);
    });

    it('lists every venue', async () => {
      await seed();

      expect(await service.venues()).toEqual([
        { venueKey: 'the-crown', displayName: 'The Crown', tournamentCount: 1, lastTournamentAt: '2026-12-01T12:00:00.000Z' },
      ]);
    });
  });
});

describe('startOrder', () => {
  it('orders by start, then by ID', () => {
    const place = (startsAt: string, n: number) => startOrder({ startsAt, tournamentId: tournamentId(n) });
    const inOrder = [place(inHours(1), 2), place(inHours(1), 3), place(inHours(2), 1)];
    expect([...inOrder].reverse().sort()).toEqual(inOrder);
  });
});

describe('cursors', () => {
  it('round-trip a key, and name nothing else', () => {
    const key = { startsAt: '2026-12-01T19:00:00.000Z', tournamentId: ID };
    const cursor = encodeCursor({ ...key, extra: 'x' } as typeof key);

    expect(decodeCursor(cursor)).toEqual(key);
    expect(JSON.parse(Buffer.from(cursor, 'base64url').toString())).toEqual(key);
  });

  it.each([
    ['not base64 JSON', 'nonsense'],
    ['an empty object', Buffer.from('{}').toString('base64url')],
    ['an empty startsAt', Buffer.from(JSON.stringify({ startsAt: '', tournamentId: ID })).toString('base64url')],
    ['an empty tournamentId', Buffer.from(JSON.stringify({ startsAt: 'x', tournamentId: '' })).toString('base64url')],
  ])('throw a 400 for %s', (_, cursor) => {
    expect(() => decodeCursor(cursor)).toThrow(HttpError);
  });
});

describe('StoredTournamentSchema', () => {
  it('reads a tournament not drawn, in progress or complete, and nothing else', () => {
    expect(StoredTournamentSchema.parse(undrawnTournament())).toEqual(undrawnTournament());
    expect(StoredTournamentSchema.parse(storedTournament())).toEqual(storedTournament());
    expect(StoredTournamentSchema.parse(storedTournament({ status: 'complete', champion: 'Ann' })).status).toBe('complete');
    expect(StoredTournamentSchema.safeParse({ ...storedTournament(), status: 'paused' }).success).toBe(false);
  });
});

describe('StoredTournamentSchema, scored on boards', () => {
  it('reads scoring whole, and refuses a schedule that makes no sense', () => {
    const tournament = (entry: object) => ({ ...storedTournament(), scoring: { ...scoringOf(), schedule: { 1: entry } } });
    for (const entry of [{ board: 1, state: 'waiting' }, { board: 1, state: 'live', attempt: 2 }]) {
      expect(StoredTournamentSchema.parse(tournament(entry))).toEqual(tournament(entry));
    }
    expect(StoredTournamentSchema.safeParse(tournament({ board: 1, state: 'live' })).success).toBe(false);
    expect(StoredTournamentSchema.safeParse(tournament({ board: 1, state: 'held' })).success).toBe(false);
  });

  it('reads live viewing as it was stored, and nothing else in its place (tournament-live-viewing, D4)', () => {
    const watched = storedTournament({ scoring: scoringOf({ liveViewing: true }) });
    expect(StoredTournamentSchema.parse(watched)).toEqual(watched);
    const other = { ...storedTournament(), scoring: { ...scoringOf(), liveViewing: false } };
    expect(StoredTournamentSchema.safeParse(other).success).toBe(false);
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
      startsAt: '2026-12-01T19:00:00.000Z',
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

  it('needs a start, as an instant in UTC, and keeps it in one form so that starts sort as text', () => {
    expect(accepts(valid({ startsAt: undefined }))).toBe(false);
    expect(accepts(valid({ startsAt: '2026-12-18' }))).toBe(false);
    expect(accepts(valid({ startsAt: '2026-12-18T19:30' }))).toBe(false);
    expect(accepts(valid({ startsAt: '2026-12-18T19:30:00+01:00' }))).toBe(false);
    expect(accepts(valid({ startsAt: '2026-02-30T19:30:00Z' }))).toBe(false);
    expect(CreateTournamentRequestSchema.parse(valid({ startsAt: '2026-12-18T19:30:00Z' })).startsAt).toBe('2026-12-18T19:30:00.000Z');
    expect(CreateTournamentRequestSchema.parse(valid({ startsAt: '2026-12-18T19:30:00.1Z' })).startsAt).toBe('2026-12-18T19:30:00.100Z');
  });

  it('takes a start, players and version to edit, under the same rules, and a version to draw', () => {
    const edit = { startsAt: '2026-12-18T19:30:00Z', players: [' Ann ', 'Bob', 'Cat', 'Dan'], expectedVersion: 1 };
    expect(EditTournamentRequestSchema.parse(edit)).toEqual({
      startsAt: '2026-12-18T19:30:00.000Z',
      players: ['Ann', 'Bob', 'Cat', 'Dan'],
      expectedVersion: 1,
    });
    expect(EditTournamentRequestSchema.safeParse({ ...edit, players: players(513) }).success).toBe(false);
    expect(EditTournamentRequestSchema.safeParse({ ...edit, players: undefined, maxPlayers: 4 }).success).toBe(true);
    expect(EditTournamentRequestSchema.safeParse({ ...edit, maxPlayers: 4 }).success).toBe(true);
    expect(EditTournamentRequestSchema.safeParse({ ...edit, players: players(5), maxPlayers: 4 }).success).toBe(false);
    expect(EditTournamentRequestSchema.safeParse({ ...edit, startsAt: 'soon' }).success).toBe(false);
    expect(EditTournamentRequestSchema.safeParse({ ...edit, expectedVersion: 0 }).success).toBe(false);
    expect(DrawRequestSchema.parse({ expectedVersion: 3 })).toEqual({ expectedVersion: 3 });
    expect(DrawRequestSchema.safeParse({}).success).toBe(false);
  });

  it('takes up to 512 players, or none, within a maximum of 4 to 512 (tournament-registration)', () => {
    expect(CreateTournamentRequestSchema.parse(valid({ players: undefined })).players).toEqual([]);
    for (const [maxPlayers, isAllowed] of [[3, false], [4, true], [512, true], [513, false], [4.5, false]] as const) {
      expect(accepts(valid({ players: [], maxPlayers })), `${maxPlayers}`).toBe(isAllowed);
    }
    expect(accepts(valid({ players: players(4), maxPlayers: 4 }))).toBe(true);
    expect(accepts(valid({ players: players(5), maxPlayers: 4 }))).toBe(false);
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

  it("takes scoring on 1 to 8 boards, from one of Play mode's starting scores, or none", () => {
    const scoring = (startingScore: unknown, boardCount: unknown) => accepts(valid({ scoring: { startingScore, boardCount } }));
    for (const startingScore of [301, 501, 801, 1001]) expect(scoring(startingScore, 1)).toBe(true);
    expect(scoring(501, 8)).toBe(true);
    expect(scoring(701, 1)).toBe(false);
    expect(scoring(501, 0)).toBe(false);
    expect(scoring(501, 9)).toBe(false);
    expect(scoring(501, 1.5)).toBe(false);
    expect(accepts(valid({ scoring: { startingScore: 501 } }))).toBe(false);
    expect(accepts(valid({ scoring: { startingScore: 501, boardCount: 2, held: [1] } }))).toBe(false);
    expect(accepts(valid({ scoring: { startingScore: 501, boardCount: 2, liveViewing: true } }))).toBe(true);
    expect(accepts(valid({ scoring: { startingScore: 501, boardCount: 2, liveViewing: false } }))).toBe(false);
  });

  it('takes a number of boards, and somewhere to move a match, with a version', () => {
    const count = (body: unknown) => BoardCountRequestSchema.safeParse(body).success;
    expect(count({ boardCount: 8, expectedVersion: 1 })).toBe(true);
    expect(count({ boardCount: 9, expectedVersion: 1 })).toBe(false);
    expect(count({ boardCount: 8 })).toBe(false);

    const move = (body: unknown) => MoveMatchRequestSchema.safeParse(body).success;
    for (const to of ['queue', 'hold', { board: 1 }]) expect(move({ to, expectedVersion: 1 })).toBe(true);
    for (const to of ['live', { board: 0 }, { board: 1, state: 'live' }, undefined]) expect(move({ to, expectedVersion: 1 })).toBe(false);
    expect(move({ to: 'hold' })).toBe(false);
  });

  it('takes a valid name to rename a player', () => {
    expect(RenamePlayerRequestSchema.parse({ name: ' Anne ', expectedVersion: 2 })).toEqual({ name: 'Anne', expectedVersion: 2 });
    expect(RenamePlayerRequestSchema.safeParse({ name: 'bye', expectedVersion: 2 }).success).toBe(false);
  });
});
