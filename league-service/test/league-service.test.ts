import { HttpError } from '@dartsy/shared/http';
import { hashSecret } from '@dartsy/shared/secrets';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FreeWeek } from '../src/fixture-rules';
import { logger } from '../src/config';
import { MAX_ADMINISTRATORS, MAX_INVITATIONS, MAX_SEASONS, type SeasonStatus, type StoredLeague } from '../src/league';
import { MAX_PLAY_OFFS } from '../src/play-off-rules';
import { DELETE_BUDGET_MS, INVITATION_MS, LeagueService } from '../src/league-service';
import {
  DIVISIONS,
  FakeLeagueRepository,
  LEAGUE_ID,
  RULES,
  SEASON_ID,
  codeOf,
  createLeagueRequest,
  createSeasonRequest,
  fixture,
  freeWeek,
  hashOf,
  listedSeason,
  storedCode,
  storedDivision,
  storedLeague,
  storedPlayOff,
  storedResult,
  storedSeason,
  uuid,
} from './fakes';

const NOW = '2026-12-26T12:00:00.000Z';
const BOB = { adminId: uuid(902), subject: 'bob', name: 'Bob', isCreator: false };

let repository: FakeLeagueRepository;
let service: LeagueService;
let now: number;

beforeEach(() => {
  repository = new FakeLeagueRepository();
  for (const n of [1, 2]) repository.codes.set(hashOf(n), storedCode());
  now = Date.parse(NOW);
  service = new LeagueService(repository, () => uuid(901), () => new Date(now));
});

async function statusOf(promise: Promise<unknown>): Promise<number> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpError) return error.statusCode;
    throw error;
  }
  return 200;
}

/** Alice's league at version 2, helped by Bob, with one season with a fixture in each division. */
async function withSeason(status: SeasonStatus, change: { resultCount?: number; fixtureCounts?: number[]; more?: StoredLeague['seasons'] } = {}) {
  const { more = [], resultCount = 0, fixtureCounts = [1, 1] } = change;
  const administrators = [...storedLeague().administrators, BOB];
  repository.store(storedLeague({ administrators }));
  const divisions = [1, 2].map((n) => storedDivision(n, { fixtures: [fixture(1)] }));
  const league = storedLeague({ administrators, seasons: [listedSeason(status), ...more], seasonsAllowed: 0, version: 2 });
  await repository.createSeason(league, 1, storedSeason({ status, resultCount, fixtureCounts }), divisions);
}

const stored = () => repository.leagues.get(LEAGUE_ID)!;
const season = () => repository.seasons.get(`${LEAGUE_ID}/${SEASON_ID}`)!;
const division = (n: number) => repository.divisions.get(`${LEAGUE_ID}/${SEASON_ID}/${n}`)!;
/** Someone else changes the league just before the next write. */
const changeLeagueFirst = () => (repository.beforeWrite = () => stored().version++);

describe('create', () => {
  it('stores the league under its creator, and returns it', async () => {
    const view = await service.create('alice', 'Alice', createLeagueRequest());
    expect(stored()).toEqual(storedLeague({ createdAt: NOW }));
    // Not taken for a resend, which reads it back.
    expect(repository.finds).toEqual([]);
    expect(view).toMatchObject({ address: 'ewdl', role: 'creator', seasons: [], currentSeasonId: null });
  });

  it('dates it from the real clock', async () => {
    await new LeagueService(repository, () => uuid(901)).create('alice', 'Alice', createLeagueRequest());
    expect(Math.abs(Date.parse(stored().createdAt) - Date.now())).toBeLessThan(60_000);
  });

  it('returns the league as it is now to a resend, whatever has changed since', async () => {
    await withSeason('live');
    const view = await service.create('alice', 'Alice', createLeagueRequest());
    expect(view.seasons).toHaveLength(1);
    expect(repository.finds).toEqual([{ what: 'league', consistent: true }]);
  });

  it("refuses an ID that's someone else's, even one of its administrators'", async () => {
    await withSeason('live');
    expect(await statusOf(service.create('bob', 'Bob', createLeagueRequest()))).toBe(409);
    expect(await statusOf(service.create('carol', 'Carol', createLeagueRequest()))).toBe(409);
  });

  it('refuses if the league with that ID has gone again', async () => {
    repository.create = async () => 'idTaken';
    expect(await statusOf(service.create('alice', 'Alice', createLeagueRequest()))).toBe(409);
  });

  it('refuses a taken address', async () => {
    await service.create('alice', 'Alice', createLeagueRequest());
    expect(await statusOf(service.create('alice', 'Alice', createLeagueRequest({ leagueId: uuid(2), code: codeOf(2) })))).toBe(409)
    expect(repository.codes.get(hashOf(2))).toEqual(storedCode());
  });
});

describe('list', () => {
  const names = async (list: string) => (await service.list('alice', list)).map((league) => league.name);

  beforeEach(async () => {
    const add = (n: number, name: string, change: Partial<StoredLeague>) =>
      repository.store(storedLeague({ leagueId: uuid(n), addresses: [`league-${n}`], name, ...change }));
    await add(1, 'Yorkshire', { seasons: [listedSeason('live')] });
    await add(2, 'Bradford', { seasons: [listedSeason('complete')] });
    await add(3, 'aire', { seasons: [listedSeason('draft')] });
    await add(5, 'Crewe', {});
    await add(6, 'Zetland', {});
    await add(7, 'Aberdeen', {});
    await add(4, "Bob's", { administrators: [{ ...BOB, isCreator: true }], seasons: [listedSeason('live')] });
  });

  it("lists the active, the finished, and the caller's own whatever their state, each by name", async () => {
    expect(await names('active')).toEqual(["Bob's", 'Yorkshire']);
    expect(await names('finished')).toEqual(['Bradford']);
    expect(await names('mine')).toEqual(['Aberdeen', 'aire', 'Bradford', 'Crewe', 'Yorkshire', 'Zetland']);
    expect((await service.list('alice', 'mine'))[1]).toMatchObject({ season: { status: 'draft' } });
  });

  it('refuses any other list', async () => {
    expect(await statusOf(service.list('alice', 'all'))).toBe(400);
    expect(await statusOf(service.list('alice', undefined))).toBe(400);
  });
});

describe('isAddressFree', () => {
  it('is so only for an address that nobody has, and that could be one', async () => {
    repository.store(storedLeague());
    expect(await service.isAddressFree('ewdl-2')).toBe(true);
    expect(await service.isAddressFree('EWDL')).toBe(false);
    expect(await service.isAddressFree('join')).toBe(false);
  });
});

describe('find', () => {
  it('finds a league by its ID, or its address in any capitals', async () => {
    await withSeason('live');
    for (const by of [LEAGUE_ID, 'ewdl', 'EWDL']) {
      expect(await service.find(by, 'carol')).toMatchObject({ leagueId: LEAGUE_ID, role: 'viewer' });
    }
    expect(repository.finds.every((find) => !find.consistent)).toBe(true);
  });

  it('gives the same 404 for one that has not gone live, an unknown one, and what could be neither', async () => {
    await withSeason('draft');
    for (const by of [LEAGUE_ID, 'ewdl', uuid(99), 'nobody', 'x', 'join']) {
      expect(await statusOf(service.find(by, 'carol')), by).toBe(404);
    }
    expect(await statusOf(service.find('ewdl', 'bob'))).toBe(200);
    repository.finds.length = 0;
    await statusOf(service.find('nobody', 'carol'));
    expect(repository.finds).toEqual([]);
  });
});

describe('who can change a league', () => {
  const ENTERED = { score: { home: 7, away: 5 }, oneEighties: [], checkouts: [], bestLegs: [] };
  const FIXTURES = { fixtures: [fixture(1)], expectedVersion: 1 };
  const changes: [string, (subject: string, leagueId: string) => Promise<unknown>][] = [
    ['edit', (subject, id) => service.edit(id, subject, { name: 'X', description: '', address: 'ewdl', isPublic: false, expectedVersion: 2 })],
    ['createSeason', (subject, id) => service.createSeason(id, subject, createSeasonRequest({ code: codeOf(1), seasonId: uuid(102), name: 'X', expectedVersion: 2 }))],
    ['editSeason', (subject, id) => service.editSeason(id, SEASON_ID, subject, { name: 'X', startDate: '2027-01-04', expectedVersion: 2 })],
    ['setStatus', (subject, id) => service.setStatus(id, SEASON_ID, subject, { status: 'complete', expectedVersion: 2 })],
    ['saveFixtures', (subject, id) => service.saveFixtures(id, SEASON_ID, '1', subject, FIXTURES)],
    ['saveResult', (subject, id) => service.saveResult(id, SEASON_ID, '1', 'fixture1', subject, { result: ENTERED, expectedChangeId: null })],
    ['removeTeam', (subject, id) => service.removeTeam(id, SEASON_ID, '1', 't1', subject, { removal: 'void', expectedVersion: 1 })],
    ['renameTeam', (subject, id) => service.renameTeam(id, SEASON_ID, '1', 't1', subject, { name: 'X', expectedVersion: 1 })],
  ];

  it.each(changes)('%s: its creator and administrators, and nobody else', async (_, change) => {
    await withSeason('live');
    expect(await statusOf(change('carol', LEAGUE_ID))).toBe(403);
    expect(await statusOf(change('alice', uuid(99)))).toBe(404);
    expect(await statusOf(change('alice', 'ewdl'))).toBe(404);
    expect(stored().version).toBe(2);
    expect(await statusOf(change('bob', LEAGUE_ID))).toBe(200);
    // What a change is made from is read as it is now.
    expect(repository.finds.every((find) => find.consistent)).toBe(true);
  });

  it.each(changes)("%s: a league that isn't live yet is a 404 to anyone else", async (_, change) => {
    await withSeason('draft');
    expect(await statusOf(change('carol', LEAGUE_ID))).toBe(404);
  });

  it('deleteSeason: the same', async () => {
    await withSeason('draft', { more: [listedSeason('live', { seasonId: uuid(102) })] });
    expect(await statusOf(service.deleteSeason(LEAGUE_ID, SEASON_ID, 'carol'))).toBe(403);
    expect(await statusOf(service.deleteSeason(LEAGUE_ID, SEASON_ID, 'bob'))).toBe(200);
  });

  it('delete: only its creator', async () => {
    await withSeason('live');
    expect(await statusOf(service.delete(LEAGUE_ID, 'carol'))).toBe(403);
    expect(await statusOf(service.delete(LEAGUE_ID, 'bob'))).toBe(403);
    expect(await statusOf(service.delete(LEAGUE_ID, 'alice'))).toBe(200);
  });
});

describe('edit', () => {
  const request = (change = {}) => ({ name: 'New', description: 'Tuesdays', address: 'ewdl', isPublic: false, expectedVersion: 1, ...change });

  it('changes its name, description and who can view, keeping its address', async () => {
    repository.store(storedLeague());
    const view = await service.edit(LEAGUE_ID, 'alice', request());
    expect(stored()).toEqual(storedLeague({ name: 'New', description: 'Tuesdays', isPublic: false, version: 2 }));
    expect(view).toMatchObject({ name: 'New', manage: { version: 2 } });
  });

  it('puts a new address first, keeps the old one working, and can go back to it', async () => {
    repository.store(storedLeague());
    await service.edit(LEAGUE_ID, 'alice', request({ address: 'other' }));
    expect(stored().addresses).toEqual(['other', 'ewdl']);
    expect((await service.find('ewdl', 'alice')).address).toBe('other');
    await service.edit(LEAGUE_ID, 'alice', request({ expectedVersion: 2 }));
    expect(stored().addresses).toEqual(['ewdl', 'other']);
  });

  it('refuses a sixth old address, but not a return to one of the five', async () => {
    repository.store(storedLeague({ addresses: ['a-1', 'a-2', 'a-3', 'a-4', 'a-5'] }));
    await service.edit(LEAGUE_ID, 'alice', request({ address: 'a-6' }));
    expect(stored().addresses).toHaveLength(6);
    expect(await statusOf(service.edit(LEAGUE_ID, 'alice', request({ address: 'a-7', expectedVersion: 2 })))).toBe(400);
    expect(await statusOf(service.edit(LEAGUE_ID, 'alice', request({ address: 'a-5', expectedVersion: 2 })))).toBe(200);
  });

  it("refuses another league's address, and a change from an out-of-date copy, seen before or as it's saved", async () => {
    repository.store(storedLeague());
    repository.store(storedLeague({ leagueId: uuid(2), addresses: ['theirs'] }));
    expect(await statusOf(service.edit(LEAGUE_ID, 'alice', request({ address: 'theirs' })))).toBe(409);
    expect(await statusOf(service.edit(LEAGUE_ID, 'alice', request({ expectedVersion: 2 })))).toBe(409);
    changeLeagueFirst();
    expect(await statusOf(service.edit(LEAGUE_ID, 'alice', request()))).toBe(409);
    expect(stored().name).toBe('East Leeds Darts');
  });
});

describe('delete', () => {
  it('deletes everything, and frees its address', async () => {
    await withSeason('live');
    expect(await service.delete(LEAGUE_ID, 'alice')).toBe(true);
    expect([repository.leagues, repository.addresses, repository.seasons, repository.divisions].map((items) => items.size)).toEqual([0, 0, 0, 0]);
  });

  /** Batches of contents that take `ms` each, `count` of them in all. */
  function slowly(count: number, ms: number) {
    let left = count;
    repository.deleteSomeContents = async () => {
      now += ms;
      return --left > 0;
    };
  }

  it('stops in time to answer, leaving the league to be deleted again', async () => {
    repository.store(storedLeague());
    slowly(3, DELETE_BUDGET_MS / 2);
    expect(await service.delete(LEAGUE_ID, 'alice')).toBe(false);
    expect(repository.leagues.size).toBe(1);
    expect(await service.delete(LEAGUE_ID, 'alice')).toBe(true);
  });

  it('carries on while there is time', async () => {
    repository.store(storedLeague());
    slowly(3, DELETE_BUDGET_MS / 2 - 1);
    expect(await service.delete(LEAGUE_ID, 'alice')).toBe(true);
  });

  it('refuses if the league changes meanwhile', async () => {
    repository.store(storedLeague());
    changeLeagueFirst();
    expect(await statusOf(service.delete(LEAGUE_ID, 'alice'))).toBe(409);
  });
});

describe('forgetAdministrator', () => {
  const deleted = { subject: 'deleted', name: 'Deleted player' };

  it("takes a creator's name and account off the league and its results, and leaves it to the others", async () => {
    await withSeason('live');
    const before = structuredClone(stored());
    const [byAlice, byBob] = [storedResult(1, { changedBy: 'Alice' }), storedResult(2, { changedBy: 'Bob' })];
    await repository.saveResult(byAlice, null);
    await repository.saveResult(byBob, null);

    expect(await service.forgetAdministrator('alice')).toBe(true);

    const [alice, bob] = before.administrators;
    expect(stored()).toEqual({ ...before, administrators: [{ ...alice, ...deleted }, bob], version: before.version + 1 });
    expect([...repository.results.values()]).toEqual([{ ...byAlice, changedBy: 'Deleted player' }, byBob]);
    expect(await service.list('alice', 'mine')).toEqual([]);
    expect(await service.find(LEAGUE_ID, 'bob')).toMatchObject({ creatorName: 'Deleted player', role: 'administrator' });
    expect(repository.finds.find(({ what }) => what === 'league')).toEqual({ what: 'league', consistent: true });
  });

  it('does the same for someone who helps run it', async () => {
    await withSeason('live');
    await service.forgetAdministrator('bob');
    expect(stored().administrators).toMatchObject([{ name: 'Alice', subject: 'alice' }, { ...deleted, isCreator: false }]);
  });

  it('tries again when the league is changed meanwhile, but not for ever', async () => {
    await withSeason('live');
    changeLeagueFirst();
    expect(await service.forgetAdministrator('alice')).toBe(true);
    expect(stored().administrators[0]).toMatchObject(deleted);

    repository.removeAdministrator = async () => false;
    expect(await statusOf(service.forgetAdministrator('bob'))).toBe(409);
  });

  it("passes over one the index still has, that's deleted or already done", async () => {
    await withSeason('live');
    const before = structuredClone(stored());
    repository.findByAdministrator = async () => [storedLeague(), storedLeague({ leagueId: uuid(9) })];
    expect(await service.forgetAdministrator('carol')).toBe(true);
    expect(stored()).toEqual(before);
  });

  it('stops when its time is up, and carries on when asked again', async () => {
    for (const n of [1, 2, 3]) repository.store(storedLeague({ leagueId: uuid(n), addresses: [`league-${n}`] }));
    const replace = repository.replaceChangedBy.bind(repository);
    repository.replaceChangedBy = async (...args) => {
      now += DELETE_BUDGET_MS / 2;
      return replace(...args);
    };
    expect(await service.forgetAdministrator('alice')).toBe(false);
    expect(await repository.findByAdministrator('alice')).toHaveLength(1);
    expect(await service.forgetAdministrator('alice')).toBe(true);
    expect(await repository.findByAdministrator('alice')).toEqual([]);
  });
});

describe('codes (creation-codes)', () => {
  it('makes one league, and its first season', async () => {
    const create = (code: string) => statusOf(service.create('alice', 'Alice', createLeagueRequest({ code })));
    expect(await create(codeOf(3))).toBe(403);
    expect(repository.leagues.size).toBe(0);
    // What can't be a league's code isn't looked for.
    const spy = vi.spyOn(repository, 'create');
    for (const code of ['T-0000-0000-0001', 'please']) expect(await create(code), code).toBe(403);
    expect(spy).not.toHaveBeenCalled();
    const view = await service.create('alice', 'Alice', createLeagueRequest());
    expect(view.manage?.seasonsAllowed).toBe(1);
    expect(repository.codes.get(hashOf(1))).toMatchObject({ usedAt: NOW, usedFor: LEAGUE_ID });
    const another = createLeagueRequest({ leagueId: uuid(2), address: 'other' });
    expect(await statusOf(service.create('alice', 'Alice', another))).toBe(403);
  });

  it('can be checked without being used', async () => {
    const check = (code: string) => statusOf(service.checkCode({ code }));
    expect(await check(codeOf(1).toLowerCase())).toBe(200);
    expect(await check(codeOf(1))).toBe(200);
    repository.codes.set(hashOf(1), storedCode({ validUntil: NOW }));
    expect(await Promise.all([codeOf(1), codeOf(3)].map(check))).toEqual([404, 404]);
    repository.findCode = () => {
      throw new Error('should not ask');
    };
    expect(await Promise.all(['T-0000-0000-0001', ''].map(check))).toEqual([404, 404]);
  });

  const next = (change = {}) => createSeasonRequest({ seasonId: uuid(102), name: '2028', expectedVersion: 2, ...change });

  it('are needed for a season only when the league has none left', async () => {
    await withSeason('complete');
    const create = (change = {}) => service.createSeason(LEAGUE_ID, 'bob', next(change));
    for (const code of [undefined, 'T-0000-0000-0001', codeOf(3)]) expect(await statusOf(create({ code })), code).toBe(403);
    expect(stored().seasons).toHaveLength(1);

    const view = await create({ code: codeOf(1) });
    expect(view.manage?.seasonsAllowed).toBe(0);
    expect(repository.codes.get(hashOf(1))).toMatchObject({ usedFor: `${LEAGUE_ID}/${uuid(102)}` });
    // A resend, whose code is now used.
    expect(await statusOf(create({ code: codeOf(1) }))).toBe(200);
  });

  it("aren't used up while the league has a season left, which deleting a draft gives back", async () => {
    await withSeason('complete');
    stored().seasonsAllowed = 2;
    expect((await service.createSeason(LEAGUE_ID, 'alice', next({ code: codeOf(1) }))).manage?.seasonsAllowed).toBe(1);
    expect(repository.codes.get(hashOf(1))).toEqual(storedCode());

    expect((await service.deleteSeason(LEAGUE_ID, uuid(102), 'alice')).manage?.seasonsAllowed).toBe(2);
  });

  it("don't matter to a season that's refused for something else", async () => {
    await withSeason('draft');
    expect(await statusOf(service.createSeason(LEAGUE_ID, 'alice', next({ code: codeOf(1) })))).toBe(409);
    expect(repository.codes.get(hashOf(1))).toEqual(storedCode());
  });
});

describe('createSeason', () => {
  beforeEach(() => repository.store(storedLeague()));

  it('stores a draft with its teams and rules, and starts the next one from them', async () => {
    const divisions = [['Swan', 'Crown'], ['Red Lion', 'Plough', 'Bell']];
    const rules = [{ bestOf: 7, win: 2, draw: null }, RULES];
    const view = await service.createSeason(LEAGUE_ID, 'alice', createSeasonRequest({ divisions, rules }));

    expect(season()).toEqual(storedSeason());
    expect(division(1)).toEqual(storedDivision(1, { rules: rules[0]!, teams: [{ teamId: 't1', name: 'Swan' }, { teamId: 't2', name: 'Crown' }] }));
    expect(division(2).teams.map((team) => team.name)).toEqual(['Red Lion', 'Plough', 'Bell']);
    expect(division(2).rules).toEqual(RULES);
    expect(stored()).toEqual(storedLeague({ setup: { divisions, rules }, seasons: [listedSeason('draft')], seasonsAllowed: 0, version: 2 }));
    expect(view.currentSeasonId).toBe(SEASON_ID);
  });

  it('returns the league to a resend, making nothing', async () => {
    await service.createSeason(LEAGUE_ID, 'alice', createSeasonRequest());
    const view = await service.createSeason(LEAGUE_ID, 'alice', createSeasonRequest());
    expect(view.manage?.version).toBe(2);
    expect(stored().version).toBe(2);
  });

  it('refuses a second draft, but not a draft beside a live season', async () => {
    const next = createSeasonRequest({ seasonId: uuid(102), name: '2028', expectedVersion: 2, code: codeOf(1) });
    await service.createSeason(LEAGUE_ID, 'alice', createSeasonRequest());
    expect(await statusOf(service.createSeason(LEAGUE_ID, 'alice', next))).toBe(409);
    stored().seasons[0]!.status = 'live';
    expect(await statusOf(service.createSeason(LEAGUE_ID, 'alice', next))).toBe(200);
  });

  it("refuses another season's name, whatever its capitals", async () => {
    stored().seasons = [listedSeason('complete', { seasonId: uuid(102), name: 'SUMMER' })];
    expect(await statusOf(service.createSeason(LEAGUE_ID, 'alice', createSeasonRequest({ name: 'Summer' })))).toBe(400);
  });

  // 367 days either way, from midnight at the start of the day.
  it.each([
    ['2025-12-25', 200],
    ['2025-12-24', 400],
    ['2027-12-28', 200],
    ['2027-12-29', 400],
  ])('from %s: %i', async (startDate, status) => {
    expect(await statusOf(service.createSeason(LEAGUE_ID, 'alice', createSeasonRequest({ startDate })))).toBe(status);
  });

  it('from exactly 367 days ahead', async () => {
    now = Date.parse('2026-12-26');
    expect(await statusOf(service.createSeason(LEAGUE_ID, 'alice', createSeasonRequest({ startDate: '2027-12-28' })))).toBe(200);
  });

  it(`allows ${MAX_SEASONS} seasons`, async () => {
    const past = (count: number) =>
      Array.from({ length: count }, (_, index) => listedSeason('complete', { seasonId: uuid(200 + index), name: `S${index}` }));
    stored().seasons = past(MAX_SEASONS);
    expect(await statusOf(service.createSeason(LEAGUE_ID, 'alice', createSeasonRequest()))).toBe(400);
    stored().seasons = past(MAX_SEASONS - 1);
    expect(await statusOf(service.createSeason(LEAGUE_ID, 'alice', createSeasonRequest()))).toBe(200);
  });

  it("refuses one made from an out-of-date copy, seen before or as it's saved", async () => {
    expect(await statusOf(service.createSeason(LEAGUE_ID, 'alice', createSeasonRequest({ expectedVersion: 2 })))).toBe(409);
    changeLeagueFirst();
    expect(await statusOf(service.createSeason(LEAGUE_ID, 'alice', createSeasonRequest()))).toBe(409);
    expect(repository.seasons.size).toBe(0);
  });
});

describe('editSeason', () => {
  const edit = (change = {}, seasonId = SEASON_ID) =>
    service.editSeason(LEAGUE_ID, seasonId, 'alice', { name: '2027', startDate: '2027-01-04', expectedVersion: 2, ...change });

  it("changes a draft's name and start, in the season and the league's list, and no other season", async () => {
    const other = listedSeason('live', { seasonId: uuid(102), name: 'Now' });
    await withSeason('draft', { more: [other] });
    const view = await edit({ name: 'Spring', startDate: '2027-02-01' });
    expect(season()).toMatchObject({ name: 'Spring', startDate: '2027-02-01', version: 2 });
    expect(view.seasons).toEqual([listedSeason('draft', { name: 'Spring', startDate: '2027-02-01' }), other]);
    expect(stored().version).toBe(3);
  });

  it('allows other capitals in its own name, but not the name of another', async () => {
    await withSeason('draft', { more: [listedSeason('live', { seasonId: uuid(102), name: 'Now' })] });
    expect(await statusOf(edit({ name: 'now' }))).toBe(400);
    expect(await statusOf(edit({ name: '2027' }))).toBe(200);
  });

  it('checks the start only if it changes, and allows no change once live', async () => {
    await withSeason('draft');
    expect(await statusOf(edit({ startDate: '2030-01-01' }))).toBe(400);
    now = Date.parse('2030-01-01');
    expect(await statusOf(edit({ name: 'Late' }))).toBe(200);
    season().status = 'live';
    expect(await statusOf(edit({ startDate: '2030-01-01', expectedVersion: 3 }))).toBe(409);
    expect(await statusOf(edit({ name: 'Live', expectedVersion: 3 }))).toBe(200);
  });

  it("refuses an unknown season, and a change from an out-of-date copy, seen before or as it's saved", async () => {
    await withSeason('draft');
    expect(await statusOf(edit({}, uuid(199)))).toBe(404);
    expect(await statusOf(edit({ expectedVersion: 1 }))).toBe(409);
    changeLeagueFirst();
    expect(await statusOf(edit())).toBe(409);
  });
});

describe('setStatus', () => {
  const set = (status: SeasonStatus, expectedVersion = 2) => service.setStatus(LEAGUE_ID, SEASON_ID, 'alice', { status, expectedVersion });

  const allowed = ['draft to live', 'live to draft', 'live to complete', 'complete to live'];
  const statuses: SeasonStatus[] = ['draft', 'live', 'complete'];
  it.each(statuses.flatMap((from) => statuses.map((to) => [from, to] as const)))('from %s to %s', async (from, to) => {
    await withSeason(from);
    const isAllowed = allowed.includes(`${from} to ${to}`);
    expect(await statusOf(set(to))).toBe(isAllowed ? 200 : 409);
    expect(season().status).toBe(isAllowed ? to : from);
    expect(stored().seasons[0]!.status).toBe(isAllowed ? to : from);
  });

  it('goes live only with a fixture in every division', async () => {
    await withSeason('draft', { fixtureCounts: [1, 0] });
    expect(await statusOf(set('live'))).toBe(409);
    season().fixtureCounts = [1, 1];
    expect(await statusOf(set('live'))).toBe(200);
  });

  it('goes back to a draft only with no results', async () => {
    await withSeason('live', { resultCount: 1 });
    expect(await statusOf(set('draft'))).toBe(409);
    expect(await statusOf(set('complete'))).toBe(200);
  });

  it.each<[SeasonStatus, SeasonStatus, SeasonStatus, number]>([
    ['draft', 'live', 'live', 409],
    ['complete', 'live', 'live', 409],
    ['live', 'draft', 'draft', 409],
    ['live', 'complete', 'complete', 200],
    ['draft', 'live', 'complete', 200],
  ])('from %s to %s, beside one that is %s: %i', async (from, to, other, status) => {
    await withSeason(from, { more: [listedSeason(other, { seasonId: uuid(102) })] });
    expect(await statusOf(set(to))).toBe(status);
  });

  it("refuses a change from an out-of-date copy, and if a division's fixtures change as it goes live", async () => {
    await withSeason('draft');
    expect(await statusOf(set('live', 1))).toBe(409);
    repository.beforeWrite = () => season().version++;
    expect(await statusOf(set('live'))).toBe(409);
  });
});

describe("divisions' names (D52)", () => {
  const names = ['Gold', 'Silver'];
  const edit = (divisionNames: string[] | undefined, seasonId = SEASON_ID) =>
    service.editSeason(LEAGUE_ID, seasonId, 'alice', {
      name: stored().seasons.find((other) => other.seasonId === seasonId)!.name,
      startDate: '2027-01-04',
      expectedVersion: stored().version,
      ...(divisionNames && { divisionNames }),
    });

  it("come from the league's setup to its first season, and are shown to everyone", async () => {
    const created = await service.create('alice', 'Alice', createLeagueRequest({ divisionNames: names }));
    expect(created.manage?.setup.divisionNames).toEqual(names);
    const view = await service.createSeason(LEAGUE_ID, 'alice', createSeasonRequest({ divisionNames: ['Gold', ''] }));
    expect(view.seasons[0]!.divisionNames).toEqual(['Gold', '']);
    expect(view.manage?.setup.divisionNames).toEqual(['Gold', '']);
    stored().seasons[0]!.status = 'live';
    expect((await service.findPublic(LEAGUE_ID)).seasons[0]!.divisionNames).toEqual(['Gold', '']);
  });

  it.each(['draft', 'live', 'complete'] as const)('can change in a %s season, and the next starts from them', async (status) => {
    await withSeason(status);
    const view = await edit(names);
    expect(view.seasons[0]).toEqual(listedSeason(status, { divisionNames: names }));
    expect(view.manage?.setup.divisionNames).toEqual(names);
    // An older page sends none.
    expect((await edit(undefined)).seasons[0]!.divisionNames).toEqual(names);
  });

  it("don't change the next season's if it's an older season", async () => {
    await withSeason('complete', { more: [listedSeason('draft', { seasonId: uuid(102), name: '2028' })] });
    const view = await edit(names);
    expect(view.seasons.map(({ divisionNames }) => divisionNames)).toEqual([names, undefined]);
    expect(view.manage?.setup).toEqual(storedLeague().setup);
  });

  it("don't change the next season's if that has other divisions", async () => {
    await withSeason('live');
    stored().setup.divisions = [['Red Lion', 'Crown']];
    expect((await edit(names)).manage?.setup.divisionNames).toBeUndefined();
  });

  it('have to be one for each division', async () => {
    await withSeason('live');
    expect(await statusOf(edit(['Gold']))).toBe(400);
  });
});

describe('deleteSeason', () => {
  it('deletes a draft, with its divisions', async () => {
    const live = listedSeason('live', { seasonId: uuid(102) });
    await withSeason('draft', { more: [live] });
    const view = await service.deleteSeason(LEAGUE_ID, SEASON_ID, 'alice');
    expect(view.seasons).toEqual([live]);
    expect(stored().version).toBe(3);
    expect([repository.seasons.size, repository.divisions.size]).toEqual([0, 0]);
  });

  it.each<SeasonStatus>(['live', 'complete'])('refuses one that is %s', async (status) => {
    await withSeason(status);
    expect(await statusOf(service.deleteSeason(LEAGUE_ID, SEASON_ID, 'alice'))).toBe(409);
  });

  it('refuses one unknown, or changed meanwhile', async () => {
    await withSeason('draft');
    expect(await statusOf(service.deleteSeason(LEAGUE_ID, uuid(199), 'alice'))).toBe(404);
    changeLeagueFirst();
    expect(await statusOf(service.deleteSeason(LEAGUE_ID, SEASON_ID, 'alice'))).toBe(409);
  });
});

describe('findDivision', () => {
  it('shows a division to anyone who can see its season', async () => {
    await withSeason('live');
    expect(await service.findDivision(LEAGUE_ID, SEASON_ID, '2', 'carol')).toEqual({
      season: { seasonId: SEASON_ID, name: '2027', startDate: '2027-01-04', status: 'live', divisionCount: 2 },
      division: 2,
      rules: RULES,
      teams: [{ teamId: 't1', name: 'Railway' }, { teamId: 't2', name: 'Swan' }],
      fixtures: [fixture(1)],
      freeWeeks: [],
      results: [],
      playOffs: [],
      standings: [expect.objectContaining({ teamId: 't1', position: 1, isShared: true }), expect.objectContaining({ teamId: 't2' })],
      stats: { most180s: [], highestCheckouts: [], bestLegs: [] },
      version: 1,
    });
    expect(repository.finds.every((find) => !find.consistent)).toBe(true);
  });

  it("hides a draft from anyone but an administrator, whether or not the league is live", async () => {
    await withSeason('draft');
    expect(await statusOf(service.findDivision(LEAGUE_ID, SEASON_ID, '1', 'carol'))).toBe(404);
    stored().seasons.push(listedSeason('live', { seasonId: uuid(102) }));
    expect(await statusOf(service.findDivision(LEAGUE_ID, SEASON_ID, '1', 'carol'))).toBe(404);
    expect(await statusOf(service.findDivision(LEAGUE_ID, SEASON_ID, '1', 'bob'))).toBe(200);
  });

  it.each(['3', '0', '11', 'x', '1x'])('has no division %j', async (number) => {
    await withSeason('live');
    expect(await statusOf(service.findDivision(LEAGUE_ID, SEASON_ID, number, 'alice'))).toBe(404);
  });

  it('is a 404 for an unknown league or season, or one deleted as it is read', async () => {
    await withSeason('live');
    expect(await statusOf(service.findDivision(uuid(99), SEASON_ID, '1', 'alice'))).toBe(404);
    expect(await statusOf(service.findDivision('ewdl', SEASON_ID, '1', 'alice'))).toBe(404);
    expect(await statusOf(service.findDivision(LEAGUE_ID, uuid(199), '1', 'alice'))).toBe(404);
    repository.seasons.clear();
    expect(await statusOf(service.findDivision(LEAGUE_ID, SEASON_ID, '1', 'alice'))).toBe(404);
  });
});

/** Stores fixture `n`'s result as if it had been entered. */
const enter = (n: number, change = {}) => repository.saveResult(storedResult(n, change), null);

describe('results', () => {
  const RESULT = { score: { home: 7, away: 5 }, oneEighties: [{ teamId: 't1', player: 'Dave', count: 2 }], checkouts: [], bestLegs: [] };
  const save = (result: typeof RESULT | null, expectedChangeId: string | null = null, fixtureId = 'fixture1', subject = 'bob') =>
    service.saveResult(LEAGUE_ID, SEASON_ID, '1', fixtureId, subject, { result, expectedChangeId });
  const results = () => [...repository.results.values()];

  it('enters one, updating the table and stats, and says who entered it', async () => {
    await withSeason('live');
    const view = await save(RESULT);
    const manage = { changeId: uuid(901), changedBy: 'Bob', changedAt: NOW };
    expect(results()).toEqual([
      { ...RESULT, ...manage, leagueId: LEAGUE_ID, seasonId: SEASON_ID, division: 1, fixtureId: 'fixture1' },
    ]);
    expect(view.results).toEqual([{ ...RESULT, fixtureId: 'fixture1', manage }]);
    expect(view.standings.map(({ teamId, position, points }) => [teamId, position, points])).toEqual([['t1', 1, 3], ['t3', 2, 0], ['t2', 3, 0]]);
    expect(view.stats.most180s).toMatchObject([{ player: 'Dave', count: 2 }]);
    expect(season().resultCount).toBe(1);
    expect(await service.findDivision(LEAGUE_ID, SEASON_ID, '1', 'alice')).toEqual(view);
  });

  it('edits one, leaving no trace of the old score, and keeps the others', async () => {
    await withSeason('live');
    division(1).fixtures = [fixture(1), fixture(2, 't2', 't3')];
    await enter(1);
    await enter(2);
    const view = await save({ ...RESULT, score: { home: 4, away: 8 } }, 'change-1');
    expect(view.results.map(({ fixtureId, score }) => [fixtureId, score.home])).toEqual([['fixture1', 4], ['fixture2', 7]]);
    const second = { ...RESULT, oneEighties: [{ teamId: 't3', player: 'Ann', count: 1 }] };
    expect((await save(second, 'change-2', 'fixture2')).results.map((result) => result.oneEighties.length)).toEqual([1, 1]);
    expect(view.standings[0]).toMatchObject({ teamId: 't2', played: 2, points: 6 });
    expect(season().resultCount).toBe(2);
  });

  it('clears one, as if it had never been entered', async () => {
    await withSeason('live');
    const before = await service.findDivision(LEAGUE_ID, SEASON_ID, '1', 'alice');
    await enter(1);
    expect(await save(null, 'change-1')).toEqual(before);
    expect(results()).toEqual([]);
    expect(season().resultCount).toBe(0);

    division(1).fixtures.push(fixture(2));
    await enter(1);
    await enter(2);
    expect((await save(null, 'change-1')).results).toMatchObject([{ fixtureId: 'fixture2', manage: { changeId: 'change-2' } }]);
  });

  it('refuses one entered, edited or cleared by someone else first', async () => {
    await withSeason('live');
    expect(await statusOf(save(RESULT, 'change-1'))).toBe(409);
    await enter(1);
    expect(await statusOf(save(RESULT))).toBe(409);
    expect(await statusOf(save(null, 'change-0'))).toBe(409);
    repository.beforeWrite = () => (results()[0]!.changeId = 'change-2');
    expect(await statusOf(save(RESULT, 'change-1'))).toBe(409);
    expect(results()[0]!.changeId).toBe('change-2');
    repository.beforeWrite = () => (results()[0]!.changeId = 'change-3');
    expect(await statusOf(save(null, 'change-2'))).toBe(409);
    expect(results()).toHaveLength(1);
  });

  it('refuses one while a draft or once finished, or if that happens meanwhile', async () => {
    await withSeason('draft');
    expect(await statusOf(save(RESULT))).toBe(409);
    // Whatever else is wrong with it.
    expect(await statusOf(save(RESULT, null, 'fixture2'))).toBe(409);
    season().status = 'complete';
    expect(await statusOf(save(RESULT))).toBe(409);
    season().status = 'live';
    repository.beforeWrite = () => (season().status = 'complete');
    expect(await statusOf(save(RESULT))).toBe(409);
    expect(results()).toEqual([]);
  });

  it("refuses an unknown fixture, and a result that can't be right", async () => {
    await withSeason('live');
    expect(await statusOf(save(RESULT, null, 'fixture2'))).toBe(404);
    expect(await statusOf(save({ ...RESULT, score: { home: 7, away: 6 } }))).toBe(400);
    expect(await statusOf(save({ ...RESULT, oneEighties: [{ teamId: 't3', player: 'Dave', count: 1 }] }))).toBe(400);
  });

  it('shows who entered one to administrators only', async () => {
    await withSeason('live');
    await enter(1);
    const seen = async (subject: string) => (await service.findDivision(LEAGUE_ID, SEASON_ID, '1', subject)).results[0]!.manage;
    expect(await seen('bob')).toMatchObject({ changedBy: 'Alice' });
    expect(await seen('carol')).toBeNull();
  });

  it("gives them in their fixtures' order, and leaves out one whose fixture has gone", async () => {
    await withSeason('live');
    division(1).fixtures = [fixture(2), fixture(1)];
    for (const n of [1, 2, 3]) await enter(n);
    const view = await service.findDivision(LEAGUE_ID, SEASON_ID, '1', 'carol');
    expect(view.results.map((result) => result.fixtureId)).toEqual(['fixture2', 'fixture1']);
    expect(view.standings[0]!.played).toBe(2);
  });

  it('are still there after a date changes or a team is renamed', async () => {
    await withSeason('live');
    await enter(1);
    const moved = await service.saveFixtures(LEAGUE_ID, SEASON_ID, '1', 'alice', {
      fixtures: [fixture(1, 't1', 't2', '2027-02-01')],
      expectedVersion: 1,
    });
    expect(moved.results).toMatchObject([{ manage: { changedBy: 'Alice' } }]);
    const renamed = await service.renameTeam(LEAGUE_ID, SEASON_ID, '1', 't1', 'alice', { name: 'Bell', expectedVersion: 2 });
    expect(renamed.results).toEqual(moved.results);
  });
});

describe("divisions' own formats (D53)", () => {
  it('decide which scores are allowed, and the points for them', async () => {
    await withSeason('live');
    division(2).rules = { bestOf: 7, win: 2, draw: null };
    const save = (number: string, home: number, away: number) =>
      service.saveResult(LEAGUE_ID, SEASON_ID, number, 'fixture1', 'alice', {
        result: { score: { home, away }, oneEighties: [], checkouts: [], bestLegs: [] },
        expectedChangeId: null,
      });
    expect(await statusOf(save('1', 4, 3))).toBe(400);
    expect(await statusOf(save('2', 7, 5))).toBe(400);
    const [first, second] = [await save('1', 7, 5), await save('2', 4, 3)];
    expect([first, second].map(({ rules }) => rules.bestOf)).toEqual([12, 7]);
    expect([first, second].map(({ standings }) => standings[0]!.points)).toEqual([3, 2]);
  });
});

describe('play-offs (D48)', () => {
  const details = { title: 'Play-off', date: '2027-05-03', bestOf: 13, homeId: '1/t1', awayId: '1/t2', venue: null };
  const won = (home: number, away: number, change = {}) => ({ score: { home, away }, oneEighties: [], checkouts: [], bestLegs: [], ...change });
  const save = (n: number, change = {}, subject = 'alice', shown = '1') =>
    service.savePlayOff(LEAGUE_ID, SEASON_ID, shown, `playoff${n}`, subject, { ...details, result: null, expectedChangeId: null, ...change });
  const remove = (n: number, subject = 'alice') => service.deletePlayOff(LEAGUE_ID, SEASON_ID, '1', `playoff${n}`, subject);
  const side = (id: string, name: string) => ({ teamId: id, division: Number(id[0]), name });
  const find = (n: number, subject = 'carol') => service.findDivision(LEAGUE_ID, SEASON_ID, String(n), subject);

  beforeEach(() => withSeason('complete'));

  it('is made, given a result, corrected and deleted, by any administrator', async () => {
    const made = await save(1, {}, 'bob');
    const view = { playOffId: 'playoff1', title: 'Play-off', date: '2027-05-03', bestOf: 13, home: side('1/t1', 'Red Lion'), away: side('1/t2', 'Crown'), venue: null };
    const manage = { changeId: uuid(901), changedBy: 'Bob', changedAt: NOW };
    expect(made).toMatchObject({ division: 1, playOffs: [{ ...view, result: null, manage }] });
    // What it's based on is read as it is now.
    expect(repository.finds.every(({ consistent }) => consistent)).toBe(true);
    const result = won(5, 7, { oneEighties: [{ teamId: '1/t2', player: 'Dave', count: 2 }] });
    const played = await save(1, { result, expectedChangeId: uuid(901) });
    expect(played.playOffs).toEqual([{ ...view, result, manage: { ...manage, changedBy: 'Alice' } }]);
    expect(await find(1)).toMatchObject({ playOffs: [{ ...view, result, manage: null }], results: [], stats: { most180s: [] } });
    expect((await remove(1)).playOffs).toEqual([]);
    expect(repository.playOffs.size).toBe(0);
  });

  it("puts its winner above its loser in the table, and counts in nothing else", async () => {
    // All level with no points: A to Z.
    expect((await find(1)).standings.map(({ teamId }) => teamId)).toEqual(['t2', 't3', 't1']);
    const { standings } = await save(1, { result: won(7, 3) });
    expect(standings).toMatchObject([
      { teamId: 't1', position: 1, played: 0, points: 0, isShared: false },
      { teamId: 't2', position: 2, isShared: true },
      { teamId: 't3', position: 2, isShared: true },
    ]);
  });

  it('can be between divisions, and is then in both, changing neither table', async () => {
    const before = [(await find(1)).standings, (await find(2)).standings];
    await save(1, { title: 'Promotion', homeId: '1/t3', awayId: '2/t2', result: won(2, 7) });
    for (const n of [1, 2]) {
      const { playOffs, standings } = await find(n);
      expect(playOffs).toMatchObject([{ title: 'Promotion', home: side('1/t3', 'Plough'), away: side('2/t2', 'Swan') }]);
      expect(standings).toEqual(before[n - 1]);
    }
  });

  it("isn't in a division it has no team from, even the one it's made from", async () => {
    expect((await save(1, { homeId: '2/t1', awayId: '2/t2' })).playOffs).toEqual([]);
    expect((await find(2)).playOffs).toHaveLength(1);
    expect((await save(2)).playOffs.map(({ playOffId }) => playOffId)).toEqual(['playoff2']);
  });

  it('is for its creator and administrators to change, and nobody else', async () => {
    await save(1);
    for (const change of [() => save(2, {}, 'carol'), () => remove(1, 'carol')]) expect(await statusOf(change())).toBe(403);
    expect(await statusOf(remove(1, 'bob'))).toBe(200);
  });

  it('is only for a finished season, and stays, unchanged, if that is reopened', async () => {
    await save(1);
    await service.setStatus(LEAGUE_ID, SEASON_ID, 'alice', { status: 'live', expectedVersion: 2 });
    expect(await statusOf(save(2, { homeId: '1/t9' }))).toBe(409);
    expect(await statusOf(remove(1))).toBe(409);
    expect(await statusOf(remove(9))).toBe(409);
    const entered = { result: won(7, 5), expectedChangeId: null };
    expect((await service.saveResult(LEAGUE_ID, SEASON_ID, '1', 'fixture1', 'alice', entered)).playOffs).toHaveLength(1);
    const renamed = await service.renameTeam(LEAGUE_ID, SEASON_ID, '1', 't1', 'alice', { name: 'Lion', expectedVersion: 1 });
    expect(renamed.playOffs[0]!.home.name).toBe('Lion');
    const cleared = { result: null, expectedChangeId: uuid(901) };
    expect((await service.saveResult(LEAGUE_ID, SEASON_ID, '1', 'fixture1', 'alice', cleared)).playOffs).toHaveLength(1);
    const dated = await service.saveFixtures(LEAGUE_ID, SEASON_ID, '1', 'alice', { fixtures: [fixture(1)], expectedVersion: 2 });
    expect(dated.playOffs).toHaveLength(1);
  });

  it('refuses a stale change, and one overtaken as it is saved', async () => {
    // Whatever else is wrong with it.
    expect(await statusOf(save(1, { expectedChangeId: 'other', homeId: '1/t9' }))).toBe(409);
    await save(1);
    expect(await statusOf(save(1))).toBe(409);
    const reopenFirst = () => (repository.beforeWrite = () => (season().status = 'live'));
    reopenFirst();
    expect(await statusOf(save(2))).toBe(409);
    season().status = 'complete';
    reopenFirst();
    expect(await statusOf(remove(1))).toBe(409);
    expect(repository.playOffs.size).toBe(1);
  });

  it.each([
    ['a team against itself', { awayId: '1/t1' }],
    ['a home team not in the division', { homeId: '1/t9' }],
    ['an away team in no division', { awayId: '3/t1' }],
    ['a score that ends nothing', { result: won(6, 6) }],
    ["a player from neither team", { result: won(7, 5, { oneEighties: [{ teamId: 't1', player: 'Dave', count: 1 }] }) }],
  ])('refuses %s', async (_, change) => {
    expect(await statusOf(save(1, change))).toBe(400);
    expect(repository.playOffs.size).toBe(0);
  });

  it('has a limit, which leaves those there free to change', async () => {
    for (let n = 1; n < MAX_PLAY_OFFS; n++) repository.playOffs.set(`${LEAGUE_ID}/${SEASON_ID}/${n}`, storedPlayOff(n));
    await save(99);
    expect(await statusOf(save(98))).toBe(400);
    expect(await statusOf(save(99, { title: 'Final', expectedChangeId: uuid(901) }))).toBe(200);
  });

  it("is a 404 for one that isn't there", async () => {
    expect(await statusOf(remove(1))).toBe(404);
  });
});

describe('administrators', () => {
  /** The code of invitation `n`: as long as a real one. */
  const code = (n: number) => String(n).padStart(43, 'c');

  beforeEach(async () => {
    let [ids, codes] = [0, 0];
    service = new LeagueService(repository, () => uuid(910 + ids++), () => new Date(now), () => code(++codes));
    await withSeason('live');
  });

  const invite = () => service.invite(LEAGUE_ID, 'alice');
  const accept = (n = 1, subject = 'carol') => service.acceptInvitation(code(n), subject, 'Carol');
  const check = (n = 1, subject = 'carol') => service.checkInvitation(code(n), subject);
  const names = () => stored().administrators.map((administrator) => administrator.name);
  /** Someone else changes the league before each of the next `count` writes. */
  const changeLeagueBefore = (count: number) => {
    repository.beforeWrite = () => {
      stored().version++;
      if (count > 1) changeLeagueBefore(count - 1);
    };
  };

  describe('invite', () => {
    it('gives the creator a code that is good for 7 days, and stores only its hash', async () => {
      const { code: given, league } = await invite();
      const invitation = { invitationId: uuid(910), createdAt: NOW, expiresAt: '2027-01-02T12:00:00.000Z' };
      expect(given).toBe(code(1));
      expect(league.manage).toMatchObject({ invitations: [invitation], version: 3 });
      expect(stored().invitations).toEqual([{ ...invitation, codeHash: hashSecret(code(1)) }]);
      expect(JSON.stringify([...repository.leagues, ...repository.invitations])).not.toContain(code(1));
    });

    it('makes a code of 256 random bits', async () => {
      const real = new LeagueService(repository, () => uuid(910));
      const { code: given } = await real.invite(LEAGUE_ID, 'alice');
      expect(Buffer.from(given, 'base64url')).toHaveLength(32);
      expect((await real.checkInvitation(given, 'carol')).name).toBe('East Leeds Darts');
    });

    it('is for the creator only', async () => {
      expect(await statusOf(service.invite(LEAGUE_ID, 'bob'))).toBe(403);
      expect(await statusOf(service.invite(LEAGUE_ID, 'carol'))).toBe(403);
      expect(await statusOf(service.invite(uuid(99), 'alice'))).toBe(404);
    });

    it(`allows ${MAX_INVITATIONS} unused at a time, not counting any that have expired`, async () => {
      for (let n = 0; n < MAX_INVITATIONS; n++) await invite();
      expect(await statusOf(invite())).toBe(400);
      now += INVITATION_MS;
      await invite();
      expect(stored().invitations).toHaveLength(1);
    });

    it(`allows ${MAX_ADMINISTRATORS} administrators, counting the unused invitations`, async () => {
      const others = Array.from({ length: MAX_ADMINISTRATORS - 3 }, (_, n) => ({ ...BOB, adminId: uuid(950 + n), subject: `s${n}` }));
      stored().administrators.push(...others);
      await invite();
      expect(await statusOf(invite())).toBe(400);
      await accept();
      expect(stored().administrators).toHaveLength(MAX_ADMINISTRATORS);
      expect(await statusOf(invite())).toBe(400);
    });
  });

  describe('check', () => {
    it('names the league, using nothing up', async () => {
      await invite();
      expect(await check()).toEqual({ name: 'East Leeds Darts', address: 'ewdl', isAdministrator: false });
      expect(stored().invitations).toHaveLength(1);
      // Read as it is now: it may have just been cancelled.
      expect(repository.finds.at(-1)).toEqual({ what: 'league', consistent: true });
    });

    it('tells someone who runs the league already, even once the invitation has been used', async () => {
      await invite();
      expect((await check(1, 'bob')).isAdministrator).toBe(true);
      await accept();
      expect((await check()).isAdministrator).toBe(true);
      expect(await statusOf(check(1, 'dan'))).toBe(404);
    });
  });

  describe('accept', () => {
    it('makes them an administrator, who can do what one can, and uses it up', async () => {
      await invite();
      expect(await statusOf(service.saveFixtures(LEAGUE_ID, SEASON_ID, '1', 'carol', { fixtures: [fixture(1)], expectedVersion: 1 }))).toBe(403);
      const view = await accept();
      expect(view).toMatchObject({ role: 'administrator', manage: { invitations: null, version: 4 } });
      expect(stored().administrators.at(-1)).toEqual({ adminId: uuid(911), subject: 'carol', name: 'Carol', isCreator: false });
      expect(stored().invitations).toEqual([]);
      expect(await service.list('carol', 'mine')).toHaveLength(1);
      expect(await statusOf(service.saveFixtures(LEAGUE_ID, SEASON_ID, '1', 'carol', { fixtures: [fixture(1)], expectedVersion: 1 }))).toBe(200);
      expect(await statusOf(service.invite(LEAGUE_ID, 'carol'))).toBe(403);
    });

    it('works for one person only, but the same one can send it again', async () => {
      await invite();
      await accept();
      expect((await accept()).role).toBe('administrator');
      expect(await statusOf(accept(1, 'dan'))).toBe(404);
      expect(names()).toEqual(['Alice', 'Bob', 'Carol']);
    });

    it('works for one of two people at the same moment', async () => {
      await invite();
      const statuses = await Promise.all([statusOf(accept()), statusOf(accept(1, 'dan'))]);
      expect(statuses.toSorted()).toEqual([200, 404]);
      expect(names()).toHaveLength(3);
    });

    it('leaves it unused for someone who runs the league already', async () => {
      await invite();
      expect((await accept(1, 'alice')).role).toBe('creator');
      expect(stored().invitations).toHaveLength(1);
      expect(names()).toEqual(['Alice', 'Bob']);
    });

    it('stops working after 7 days, whether or not the table has dropped it', async () => {
      await invite();
      now += INVITATION_MS - 1;
      expect(await statusOf(check())).toBe(200);
      now += 1;
      expect(await statusOf(check())).toBe(404);
      expect(await statusOf(accept())).toBe(404);
    });

    it('uses up only the one accepted', async () => {
      await invite();
      await invite();
      await accept(2);
      expect(stored().invitations.map((invitation) => invitation.codeHash)).toEqual([hashSecret(code(1))]);
    });

    it('is tried again when the league has just changed, but not for ever', async () => {
      await invite();
      changeLeagueBefore(3);
      expect(await statusOf(accept())).toBe(409);
      changeLeagueBefore(2);
      expect(await statusOf(accept())).toBe(200);
    });

    it('never puts the code in the logs', async () => {
      const lines: unknown[] = [];
      const spies = (['info', 'warn', 'error'] as const).map((level) =>
        vi.spyOn(logger, level).mockImplementation((...args: unknown[]) => void lines.push(args)),
      );
      const { code: given } = await invite();
      await accept();
      const error = await accept(1, 'dan').catch((thrown: unknown) => thrown);
      spies.forEach((spy) => spy.mockRestore());
      expect(lines).toHaveLength(1);
      expect(JSON.stringify(lines) + String(error)).not.toContain(given);
    });
  });

  it.each(['', 'c', code(1).slice(1), `${code(1)}c`, `c${code(1)}`, code(1).replace('c', '+')])('refuses the code %j without looking for it', async (text) => {
    await invite();
    const find = vi.spyOn(repository, 'findIdByInvitation');
    expect(await statusOf(service.checkInvitation(text, 'carol'))).toBe(404);
    expect(await statusOf(service.acceptInvitation(text, 'carol', 'Carol'))).toBe(404);
    expect(find).not.toHaveBeenCalled();
  });

  it('refuses a made-up code, and one to a league that has gone', async () => {
    expect(await statusOf(check())).toBe(404);
    await invite();
    repository.leagues.clear();
    expect(await statusOf(check())).toBe(404);
  });

  describe('cancel', () => {
    it('stops an invitation working, and only that one', async () => {
      const first = (await invite()).league.manage!.invitations![0]!.invitationId;
      await invite();
      const view = await service.cancelInvitation(LEAGUE_ID, first, 'alice');
      expect(view.manage!.invitations).toHaveLength(1);
      expect(await statusOf(accept(1))).toBe(404);
      expect(await statusOf(accept(2))).toBe(200);
    });

    it('is for the creator only, and an invitation there is', async () => {
      await invite();
      expect(await statusOf(service.cancelInvitation(LEAGUE_ID, uuid(910), 'bob'))).toBe(403);
      expect(await statusOf(service.cancelInvitation(LEAGUE_ID, uuid(999), 'alice'))).toBe(404);
    });

    it('and inviting are tried again when the league has just changed', async () => {
      changeLeagueBefore(1);
      await invite();
      changeLeagueBefore(1);
      await service.cancelInvitation(LEAGUE_ID, stored().invitations[0]!.invitationId, 'alice');
      expect(stored().invitations).toEqual([]);
    });
  });

  describe('remove', () => {
    const remove = (subject: string, adminId = BOB.adminId) => service.removeAdministrator(LEAGUE_ID, adminId, subject);

    it('lets the creator remove one, from their next request', async () => {
      const view = await remove('alice');
      expect(view).toMatchObject({ role: 'creator', manage: { administrators: [{ name: 'Alice' }] } });
      expect(await statusOf(service.saveFixtures(LEAGUE_ID, SEASON_ID, '1', 'bob', { fixtures: [fixture(1)], expectedVersion: 1 }))).toBe(403);
      expect(await service.list('bob', 'mine')).toEqual([]);
    });

    it('lets one leave, who then sees what anyone does', async () => {
      expect(await remove('bob')).toMatchObject({ role: 'viewer', manage: null });
      expect(names()).toEqual(['Alice']);
    });

    it('gives nothing to someone who has left a league that is not live', async () => {
      stored().seasons = [listedSeason('draft')];
      expect(await remove('bob')).toBeNull();
    });

    it("refuses one administrator removing another, anyone removing the creator, and someone who isn't one", async () => {
      stored().administrators.push({ adminId: uuid(903), subject: 'carol', name: 'Carol', isCreator: false });
      expect(await statusOf(remove('carol'))).toBe(403);
      expect(await statusOf(remove('bob', uuid(901)))).toBe(403);
      expect(await statusOf(remove('alice', uuid(901)))).toBe(403);
      expect(await statusOf(remove('dan'))).toBe(403);
      expect(await statusOf(remove('alice', uuid(999)))).toBe(404);
      expect(stored().administrators).toHaveLength(3);
    });

    it("doesn't let them back in with the invitation they used, but does with a new one", async () => {
      await invite();
      await accept();
      const carol = stored().administrators.at(-1)!.adminId;
      changeLeagueBefore(1);
      await remove('alice', carol);
      expect(await statusOf(accept())).toBe(404);
      await invite();
      expect(await statusOf(accept(2))).toBe(200);
    });

    it('keeps the results they entered', async () => {
      await enter(1, { changedBy: 'Bob' });
      await remove('alice');
      expect((await service.findDivision(LEAGUE_ID, SEASON_ID, '1', 'alice')).results[0]!.manage!.changedBy).toBe('Bob');
    });
  });
});

describe('viewing without signing in', () => {
  const league = (by = 'ewdl') => service.findPublic(by);
  const shown = () => service.findPublicDivision(LEAGUE_ID, SEASON_ID, '1');

  it('shows a public league by its ID or address, and exactly these fields', async () => {
    await withSeason('live', { more: [listedSeason('draft', { seasonId: uuid(102), name: 'Secret' })] });
    const expected = {
      leagueId: LEAGUE_ID,
      address: 'ewdl',
      name: 'East Leeds Darts',
      description: 'Mondays',
      seasons: [listedSeason('live')],
      currentSeasonId: SEASON_ID,
    };
    expect(await league()).toEqual(expected);
    expect(await league('EWDL')).toEqual(expected);
    expect(await league(LEAGUE_ID)).toEqual(expected);
  });

  it('shows a neutral venue (D51), which can be changed once live', async () => {
    await withSeason('live');
    const moved = { ...fixture(1), venue: 'Town Hall' };
    await service.saveFixtures(LEAGUE_ID, SEASON_ID, '1', 'alice', { fixtures: [moved], expectedVersion: 1 });
    expect((await shown()).fixtures).toEqual([moved]);
  });

  it('shows which matches are postponed (D49)', async () => {
    await withSeason('live');
    division(1).fixtures = [{ ...fixture(1), isPostponed: true }];
    expect((await shown()).fixtures).toEqual([{ ...fixture(1), isPostponed: true }]);
  });

  it('shows a division with exactly these fields', async () => {
    await withSeason('live');
    division(1).freeWeeks = [freeWeek(1), freeWeek(2, '2027-01-18', 't3')];
    const by = { teamId: 't1', player: 'Dave' };
    const entries = { oneEighties: [{ ...by, count: 1 }], checkouts: [{ ...by, score: 100 }], bestLegs: [{ ...by, darts: 15 }] };
    await enter(1, entries);
    const played = { score: { home: 7, away: 3 }, ...entries, oneEighties: [{ teamId: '2/t1', player: 'Bo', count: 1 }] };
    repository.playOffs.set(`${LEAGUE_ID}/${SEASON_ID}/playoff1`, storedPlayOff(1, { awayId: '2/t1', venue: 'Town Hall', result: played }));
    repository.playOffs.set(`${LEAGUE_ID}/${SEASON_ID}/playoff2`, storedPlayOff(2));
    const first = { ...by, position: 1, isShared: false };
    const row = { drawn: 0, isShared: false };
    expect(await shown()).toEqual({
      season: { seasonId: SEASON_ID, name: '2027', startDate: '2027-01-04', status: 'live', divisionCount: 2 },
      division: 1,
      rules: RULES,
      teams: [{ teamId: 't1', name: 'Red Lion' }, { teamId: 't2', name: 'Crown' }, { teamId: 't3', name: 'Plough' }],
      fixtures: [fixture(1)],
      freeWeeks: [freeWeek(1), freeWeek(2, '2027-01-18', 't3')],
      results: [{ fixtureId: 'fixture1', score: { home: 7, away: 5 }, ...entries }],
      playOffs: [
        {
          playOffId: 'playoff1',
          title: 'Play-off',
          date: '2027-05-03',
          bestOf: 13,
          home: { teamId: '1/t1', division: 1, name: 'Red Lion' },
          away: { teamId: '2/t1', division: 2, name: 'Railway' },
          venue: 'Town Hall',
          result: played,
        },
        {
          playOffId: 'playoff2',
          title: 'Play-off',
          date: '2027-05-03',
          bestOf: 13,
          home: { teamId: '1/t1', division: 1, name: 'Red Lion' },
          away: { teamId: '1/t2', division: 1, name: 'Crown' },
          venue: null,
          result: null,
        },
      ],
      standings: [
        { ...row, teamId: 't1', position: 1, played: 1, won: 1, lost: 0, gamesFor: 7, gamesAgainst: 5, gamesDifference: 2, points: 3 },
        { ...row, teamId: 't3', position: 2, played: 0, won: 0, lost: 0, gamesFor: 0, gamesAgainst: 0, gamesDifference: 0, points: 0 },
        { ...row, teamId: 't2', position: 3, played: 1, won: 0, lost: 1, gamesFor: 5, gamesAgainst: 7, gamesDifference: -2, points: 0 },
      ],
      stats: {
        most180s: [{ ...first, count: 1 }],
        highestCheckouts: [{ ...first, score: 100 }],
        bestLegs: [{ ...first, darts: 15 }],
      },
    });
  });

  it('names nobody with an account', async () => {
    await withSeason('live');
    await enter(1);
    expect(JSON.stringify([await league(), await shown()])).not.toMatch(/alice|bob|manage|changed|creator|admin/i);
  });

  it('stops as soon as the league is made private', async () => {
    await withSeason('live');
    await league();
    await shown();
    // Read as they are now, for that.
    expect(repository.finds.filter((find) => find.what === 'league')).toEqual([
      { what: 'league', consistent: true },
      { what: 'league', consistent: true },
    ]);
    stored().isPublic = false;
    expect(await statusOf(league())).toBe(404);
    expect(await statusOf(league(LEAGUE_ID))).toBe(404);
    expect(await statusOf(shown())).toBe(404);
  });

  it('gives the same 404 for a draft and for what does not exist', async () => {
    await withSeason('draft');
    expect(await statusOf(league())).toBe(404);
    expect(await statusOf(shown())).toBe(404);
    // Now the league can be seen, but not its draft.
    stored().seasons.push(listedSeason('live', { seasonId: uuid(102) }));
    expect(await statusOf(league())).toBe(200);
    expect(await statusOf(shown())).toBe(404);
    expect(await statusOf(league('nobody'))).toBe(404);
    expect(await statusOf(league(uuid(99)))).toBe(404);
    expect(await statusOf(service.findPublicDivision(uuid(99), SEASON_ID, '1'))).toBe(404);
  });

  it('shows a finished season', async () => {
    await withSeason('complete');
    expect((await league()).currentSeasonId).toBe(SEASON_ID);
    expect((await shown()).season.status).toBe('complete');
  });
});

describe('saveFixtures', () => {
  const save = (fixtures: ReturnType<typeof fixture>[], expectedVersion = 1, number = '1', seasonId = SEASON_ID) =>
    service.saveFixtures(LEAGUE_ID, seasonId, number, 'alice', { fixtures, expectedVersion });

  it("replaces a draft's, soonest first, and counts them", async () => {
    await withSeason('draft');
    const view = await save([fixture(3, 't2', 't3', '2027-02-01'), fixture(2)]);
    expect(view).toMatchObject({ fixtures: [fixture(2), fixture(3, 't2', 't3', '2027-02-01')], version: 2 });
    expect(division(1)).toMatchObject({ fixtures: view.fixtures, version: 2 });
    expect(season().fixtureCounts).toEqual([2, 1]);
    await save([], 2);
    expect(season().fixtureCounts).toEqual([0, 1]);
  });

  it('refuses a team that is not in this division', async () => {
    await withSeason('draft');
    expect(await statusOf(save([fixture(1, 't1', 't3')]))).toBe(200);
    expect(await statusOf(save([fixture(1, 't1', 't3')], 1, '2'))).toBe(400);
  });

  it('changes only dates once live, and nothing once finished', async () => {
    await withSeason('live');
    expect(await statusOf(save([fixture(1, 't2', 't1')]))).toBe(409);
    expect(await statusOf(save([fixture(1, 't1', 't2', '2027-03-01')]))).toBe(200);
    expect(division(1).fixtures[0]!.date).toBe('2027-03-01');
    season().status = 'complete';
    expect(await statusOf(save([fixture(1)], 2))).toBe(409);
  });

  it('postpones a live match, which needs a new date before a result, unless it has been played (D49)', async () => {
    await withSeason('live');
    const postponed = { ...fixture(1), isPostponed: true as const };
    const enterFirst = () =>
      service.saveResult(LEAGUE_ID, SEASON_ID, '1', 'fixture1', 'alice', { result: { score: { home: 7, away: 5 }, oneEighties: [], checkouts: [], bestLegs: [] }, expectedChangeId: null });
    expect((await save([postponed])).fixtures).toEqual([postponed]);
    expect(await statusOf(enterFirst())).toBe(409);
    expect((await save([fixture(1, 't1', 't2', '2027-03-01')], 2)).fixtures).toEqual([fixture(1, 't1', 't2', '2027-03-01')]);
    expect(await statusOf(enterFirst())).toBe(200);
    expect(await statusOf(save([postponed], 3))).toBe(409);
  });

  it('saves free weeks with them, soonest first, in a draft or once live, but not once finished', async () => {
    await withSeason('draft');
    const saveAll = (freeWeeks: FreeWeek[] | undefined, expectedVersion: number) =>
      service.saveFixtures(LEAGUE_ID, SEASON_ID, '1', 'alice', { fixtures: [fixture(1)], freeWeeks, expectedVersion });
    const [later, sooner] = [freeWeek(1, '2027-02-01'), freeWeek(2, '2027-01-11', 't3')];
    expect((await saveAll([later, sooner], 1)).freeWeeks).toEqual([sooner, later]);
    expect(division(1).freeWeeks).toEqual([sooner, later]);
    // They're no fixtures: the season still needs one.
    expect(season().fixtureCounts).toEqual([1, 1]);
    // From a page that knows of none.
    expect((await saveAll(undefined, 2)).freeWeeks).toEqual([sooner, later]);
    expect(await statusOf(saveAll([freeWeek(1, '2027-01-11', 't4')], 3))).toBe(400);

    season().status = 'live';
    expect((await saveAll([later], 3)).freeWeeks).toEqual([later]);
    season().status = 'complete';
    expect(await statusOf(saveAll([], 4))).toBe(409);
  });

  it('refuses an unknown season or division', async () => {
    await withSeason('draft');
    expect(await statusOf(save([], 1, '3'))).toBe(404);
    expect(await statusOf(save([], 1, '1', uuid(199)))).toBe(404);
  });

  it("refuses a change from an out-of-date copy, seen before or as it's saved, and if the season goes live meanwhile", async () => {
    await withSeason('draft');
    expect(await statusOf(save([], 2))).toBe(409);
    repository.beforeWrite = () => division(1).version++;
    expect(await statusOf(save([]))).toBe(409);
    repository.beforeWrite = () => (season().status = 'live');
    expect(await statusOf(save([], 2))).toBe(409);
  });
});

describe('removeTeam (D50)', () => {
  const remove = (removal: 'void' | 'keep' | null, expectedVersion = 1, teamId = 't1') =>
    service.removeTeam(LEAGUE_ID, SEASON_ID, '1', teamId, 'alice', { removal, expectedVersion });
  const enterAgain = (result: object | null, expectedChangeId: string | null, fixtureId = 'fixture1') =>
    service.saveResult(LEAGUE_ID, SEASON_ID, '1', fixtureId, 'alice', { result, expectedChangeId } as Parameters<typeof service.saveResult>[5]);
  const SCORE = { score: { home: 7, away: 5 }, oneEighties: [], checkouts: [], bestLegs: [] };
  const ranks = ({ standings }: Awaited<ReturnType<typeof remove>>) => standings.map(({ teamId, played, points }) => [teamId, played, points]);

  beforeEach(async () => {
    await withSeason('live');
    division(1).fixtures = [fixture(1), fixture(2, 't2', 't3'), fixture(3, 't3', 't1')];
    await enter(1, { oneEighties: [{ teamId: 't2', player: 'Bo', count: 2 }] });
    await enter(2);
  });

  it("voids its results for both teams, and gives them back when it's put back", async () => {
    const before = await service.findDivision(LEAGUE_ID, SEASON_ID, '1', 'alice');
    const view = await remove('void');
    expect(view.teams[0]).toEqual({ teamId: 't1', name: 'Red Lion', removal: 'void' });
    expect(view.fixtures).toHaveLength(3);
    expect(view.results.map(({ fixtureId }) => fixtureId)).toEqual(['fixture2']);
    expect(ranks(view)).toEqual([['t2', 1, 3], ['t3', 1, 0]]);
    expect(view.stats.most180s).toEqual([]);
    expect(await service.findDivision(LEAGUE_ID, SEASON_ID, '1', 'alice')).toEqual(view);
    expect((await service.findPublicDivision(LEAGUE_ID, SEASON_ID, '1')).teams).toEqual(view.teams);
    // Still there, though it's in the table no more.
    expect(repository.results.size).toBe(2);

    expect(await remove(null, 2)).toEqual({ ...before, version: 3 });
    expect(division(1).teams[0]).toEqual({ teamId: 't1', name: 'Red Lion' });
  });

  it('can keep its results, which can still be corrected, but it plays no more', async () => {
    const view = await remove('keep');
    expect(view.results).toHaveLength(2);
    expect(ranks(view)).toEqual([['t1', 1, 3], ['t2', 2, 3], ['t3', 1, 0]]);
    expect(await statusOf(enterAgain(SCORE, null, 'fixture3'))).toBe(409);
    const { changeId } = view.results[0]!.manage!;
    expect(await statusOf(enterAgain(SCORE, changeId))).toBe(200);
  });

  it('takes no result for a void match, nor clears one', async () => {
    const { changeId } = (await service.findDivision(LEAGUE_ID, SEASON_ID, '1', 'alice')).results[0]!.manage!;
    await remove('void');
    expect(await statusOf(enterAgain(null, changeId))).toBe(409);
    expect(await statusOf(enterAgain(SCORE, null, 'fixture3'))).toBe(409);
  });

  it('stays removed when renamed', async () => {
    await remove('void');
    const renamed = await service.renameTeam(LEAGUE_ID, SEASON_ID, '1', 't1', 'alice', { name: 'Lion', expectedVersion: 2 });
    expect(renamed.teams[0]).toEqual({ teamId: 't1', name: 'Lion', removal: 'void' });
  });

  it('refuses an unknown team, and any unless the season is live', async () => {
    expect(await statusOf(remove('void', 1, 't4'))).toBe(404);
    season().status = 'draft';
    expect(await statusOf(remove('void'))).toBe(409);
    season().status = 'complete';
    expect(await statusOf(remove('void'))).toBe(409);
  });

  it("refuses a change from an out-of-date copy, seen before or as it's saved", async () => {
    expect(await statusOf(remove('void', 2))).toBe(409);
    repository.beforeWrite = () => division(1).version++;
    expect(await statusOf(remove('void'))).toBe(409);
  });
});

describe('renameTeam', () => {
  const rename = (name: string, teamId = 't1', expectedVersion = 1) =>
    service.renameTeam(LEAGUE_ID, SEASON_ID, '1', teamId, 'alice', { name, expectedVersion });

  it('renames a team, there and in what the next season starts from', async () => {
    await withSeason('live');
    const view = await rename('The Red Lion');
    expect(view).toMatchObject({ version: 2, teams: [{ teamId: 't1', name: 'The Red Lion' }, { name: 'Crown' }, { name: 'Plough' }] });
    expect(division(1).teams).toEqual(view.teams);
    expect(stored()).toMatchObject({ version: 3, setup: { divisions: [['The Red Lion', 'Crown', 'Plough'], DIVISIONS[1]], rules: [RULES, RULES] } });
  });

  it('allows other capitals in its own name, but no other name in the season', async () => {
    await withSeason('draft');
    expect(await statusOf(rename('CROWN'))).toBe(400);
    expect(await statusOf(rename('railway'))).toBe(400);
    expect(await statusOf(rename('RED LION'))).toBe(200);
    expect(stored().setup.divisions[0]![0]).toBe('RED LION');
  });

  it("leaves what the next season starts from alone if the new name is there already, or the old one isn't", async () => {
    await withSeason('live');
    stored().setup.divisions = [['Red Lion', 'Bell']];
    await rename('bell');
    expect(stored().setup.divisions).toEqual([['Red Lion', 'Bell']]);
    await rename('Anchor', 't2', 2);
    expect(stored().setup.divisions).toEqual([['Red Lion', 'Bell']]);
  });

  it('refuses an unknown team, and any once the season has finished', async () => {
    await withSeason('live');
    expect(await statusOf(rename('X', 't4'))).toBe(404);
    season().status = 'complete';
    expect(await statusOf(rename('X'))).toBe(409);
  });

  it("refuses a change from an out-of-date copy, seen before or as it's saved", async () => {
    await withSeason('live');
    expect(await statusOf(rename('X', 't1', 2))).toBe(409);
    changeLeagueFirst();
    expect(await statusOf(rename('X'))).toBe(409);
    expect(division(1).teams[0]!.name).toBe('Red Lion');
  });
});
