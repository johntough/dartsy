import { hashCode } from '@dartsy/shared/creation-codes';
import type { HttpError } from '@dartsy/shared/http';
import { beforeEach, describe, expect, it } from 'vitest';
import { BoardService } from '../src/board-service';
import {
  ChooseMarkerRequestSchema,
  CreateTournamentRequestSchema,
  EditTournamentRequestSchema,
  RecordBullRequestSchema,
  StoredTournamentSchema,
  TournamentService,
} from '../src/tournament';
import type { GroupStage } from '../src/group-setup';
import { type StoredTournament } from '../src/tournament-bracket';
import { type GroupTournament, groupsOf } from '../src/tournament-matches';
import { refreshGroups } from '../src/group-schedule';
import { TournamentStatsService } from '../src/tournament-stats';
import { afterLegs } from './played-match';
import { FakeBoardRepository, FakeTournamentRepository, groupTournament, groupsPlayed, storedCode, storedTournament, tournamentId, undrawnTournament } from './fakes';

/** A tournament with groups, through the services (spec: group-tournaments, rollout step 2). */

const ID = tournamentId(1);
const NOW = new Date('2026-12-16T20:00:00.000Z');
const CODE = 'T-0000-0000-0001';
const players = (count: number) => Array.from({ length: count }, (_, i) => `P${i + 1}`);
const groupStage = { maxPlayers: 24, groupCount: 2, advancing: 2, bestOf: 3, startingScore: 501 } as const;
const format = { kind: 'byRound', earlierRounds: 3, quarterFinal: 3, semiFinal: 5, final: 7 } as const;
const createBody = (change: object = {}) => ({
  tournamentId: ID,
  name: 'Friday Groups',
  venueName: 'The Crown',
  startsAt: '2026-12-18T19:30:00.000Z',
  format,
  players: players(9),
  groupStage,
  code: CODE,
  ...change,
});
const editBody = (change: object = {}) => ({ startsAt: '2026-12-18T19:30:00.000Z', players: players(9), groupStage, format, expectedVersion: 1, ...change });

let repository: FakeTournamentRepository;
let service: TournamentService;
let boards: BoardService;
let boardItems: FakeBoardRepository;

beforeEach(() => {
  repository = new FakeTournamentRepository();
  repository.codes.set(hashCode(CODE, 'tournament')!, storedCode());
  // The rng that leaves names in order.
  service = new TournamentService(repository, (max) => max - 1, () => NOW);
  boardItems = new FakeBoardRepository(repository);
  boards = new BoardService(repository, boardItems, async () => {}, () => NOW);
});

const stored = () => repository.tournaments.get(ID)!;
const statusOf = (request: Promise<unknown>) => request.then(() => 'made', (error: HttpError) => error.statusCode);
const create = (change: object = {}) => service.create('alice', 'Alice', CreateTournamentRequestSchema.parse(createBody(change)));
const pair = async (board: number) => `Board ${(await boards.pair((await boards.offerPairing(ID, String(board), 'alice')).pairing)).token}`;
const draw = () => service.draw(ID, 'alice', { expectedVersion: stored().version });
const enter = (index: number, result: { top: number; bottom: number } | { walkover: 'top' | 'bottom' } | null) =>
  service.recordResult(ID, String(index), 'alice', { result, expectedVersion: stored().version });
const top = { top: 2, bottom: 0 };

describe('the requests', () => {
  const canCreate = (change: object) => CreateTournamentRequestSchema.safeParse(createBody(change)).success;
  const canEdit = (change: object) => EditTournamentRequestSchema.safeParse(editBody(change)).success;

  it('take groups the players fit, for 8 to 48 players', () => {
    expect(canCreate({})).toBe(true);
    // Too few yet: what's asked for must suit the most there can be (tournament-registration, D15).
    expect(canCreate({ players: players(7) })).toBe(false);
    for (const count of [0, 7]) expect(canCreate({ players: players(count), groupStage: { ...groupStage, groupCount: 4 } })).toBe(true);
    expect(canCreate({ maxPlayers: 24 })).toBe(false);
    expect(canEdit({ maxPlayers: 24 })).toBe(false);
    expect(canEdit({ players: undefined })).toBe(true);
    expect(canCreate({ players: players(17) })).toBe(false);
    expect(canCreate({ players: players(24), groupStage: { ...groupStage, groupCount: 4 } })).toBe(true);
    expect(canCreate({ players: players(24), groupStage: { ...groupStage, groupCount: 4, maxPlayers: 23 } })).toBe(false);
    for (const [maxPlayers, isAllowed] of [[7, false], [8, true], [48, true], [49, false]] as const) {
      expect(canCreate({ players: players(8), groupStage: { ...groupStage, maxPlayers } }), `${maxPlayers}`).toBe(isAllowed);
    }
  });

  it.each([{ groupCount: 3 }, { advancing: 3 }, { bestOf: 4 }, { startingScore: 170 }, { boardCount: 2 }, { maxPlayers: 24.5 }])('refuse %j', (change) => {
    expect(canCreate({ groupStage: { ...groupStage, ...change } })).toBe(false);
    expect(canEdit({ groupStage: { ...groupStage, ...change } })).toBe(false);
  });

  it("don't take scoring as well: groups always have it", () => {
    expect(canCreate({ scoring: { startingScore: 501, boardCount: 2 } })).toBe(false);
    expect(canCreate({ scoring: { startingScore: 501, boardCount: 2 }, groupStage: undefined })).toBe(true);
  });

  it('change groups and the knockout format together, or neither', () => {
    expect(canEdit({})).toBe(true);
    expect(canEdit({ players: players(7) })).toBe(false);
    expect(canEdit({ groupStage: undefined })).toBe(false);
    expect(canEdit({ format: undefined })).toBe(false);
    expect(canEdit({ groupStage: undefined, format: undefined, players: players(4) })).toBe(true);
  });
});

describe('before the draw', () => {
  it('has a board for each group, with live viewing', async () => {
    const view = await create();

    expect(view).toMatchObject({ status: 'upcoming', playerCount: 9, rounds: [], scoring: { startingScore: 501, boardCount: 2, liveViewing: true } });
    const { startingScore: _, ...settings } = groupStage;
    expect(stored()).toMatchObject({ players: players(9), lines: [], results: [], format, groupStage: { ...settings, groups: [] } });
    expect(StoredTournamentSchema.parse(stored())).toEqual(stored());
    expect(await boards.view(await pair(1))).toMatchObject({ state: 'notDrawn' });
  });

  it('can have its groups, boards and formats changed with its players', async () => {
    await create();
    const fixed = { kind: 'fixed', bestOf: 5 } as const;
    const change = { players: players(20), format: fixed, groupStage: { ...groupStage, groupCount: 4, advancing: 4, startingScore: 301 } };
    await service.edit(ID, 'alice', EditTournamentRequestSchema.parse(editBody(change)));

    expect(stored()).toMatchObject({ playerCount: 20, format: fixed, version: 2, groupStage: { groupCount: 4, advancing: 4, groups: [] } });
    expect(stored().scoring).toEqual({ startingScore: 301, boardCount: 4, schedule: {}, held: [], scored: [], corrected: [], liveViewing: true });
  });

  it("can't gain or lose its groups", async () => {
    await create();
    expect(await statusOf(service.edit(ID, 'alice', EditTournamentRequestSchema.parse(editBody({ groupStage: undefined, format: undefined }))))).toBe(400);
    repository.store(undrawnTournament());
    expect(await statusOf(service.edit(ID, 'alice', EditTournamentRequestSchema.parse(editBody())))).toBe(400);
    await service.edit(ID, 'alice', { startsAt: '2026-12-18T19:30:00.000Z', players: players(5), expectedVersion: 1 });
    expect(stored()).toMatchObject({ playerCount: 5, format: { kind: 'fixed', bestOf: 5 } });
    expect(stored()).not.toHaveProperty('groupStage');
  });

  it('splits into the groups chosen, or the default for those confirmed, which is what needs boards (tournament-registration, D15)', async () => {
    const four = { ...groupStage, groupCount: 4, advancing: 1 } as const;
    await create({ players: players(7), groupStage: four });
    expect(stored().scoring!.boardCount).toBe(4);
    for (const board of [1, 2]) await pair(board);
    expect(await statusOf(draw())).toBe(400);
    await service.edit(ID, 'alice', EditTournamentRequestSchema.parse(editBody({ players: players(9), expectedVersion: 1 })));
    // The director's choice, kept by an edit that leaves the groups as they're shown.
    repository.tournaments.set(ID, { ...stored(), groupStage: { ...stored().groupStage!, groupCount: 4, advancing: 1 } });
    const edit = (change: object) => service.edit(ID, 'alice', EditTournamentRequestSchema.parse(editBody({ players: undefined, expectedVersion: stored().version, ...change })));
    await edit({ groupStage: { ...groupStage, bestOf: 5 } });
    expect(stored().groupStage).toMatchObject({ groupCount: 4, advancing: 1, bestOf: 5 });
    await edit({ groupStage: { ...four, advancing: 2 } });
    expect(stored().groupStage).toMatchObject({ groupCount: 4, advancing: 2 });
    expect(await statusOf(edit({ groupStage: { ...groupStage, groupCount: 8 }, }))).toBe('made');
    expect(await statusOf(edit({ groupStage: { ...groupStage, groupCount: 2, advancing: 1 } }))).toBe(400);
    expect(await statusOf(edit({ groupStage: { ...groupStage, maxPlayers: 8 } }))).toBe(400);

    const view = await draw();
    expect(view.groupStage).toMatchObject({ groupCount: 2, advancing: 2 });
    expect(view.groupStage!.groups.map(({ table }) => table.length)).toEqual([5, 4]);
    expect(stored()).toMatchObject({ groupStage: { groupCount: 2 }, scoring: { boardCount: 2 } });
  });

  it('can be edited to groups that suit only those confirmed', async () => {
    await create({ players: players(12), groupStage: { ...groupStage, groupCount: 4 } });
    const request = EditTournamentRequestSchema.parse(editBody({ players: undefined }));
    await service.edit(ID, 'alice', request);
    expect(stored().groupStage).toMatchObject({ groupCount: 2, advancing: 2 });
    await expect(service.edit(ID, 'alice', { ...request, maxPlayers: 24, expectedVersion: 2 })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("isn't drawn until every board is paired (D6)", async () => {
    await create();
    expect(await statusOf(draw())).toBe(400);
    await pair(1);
    // Paired when there were to be more groups: not one of these.
    repository.boardItems.get(ID)!.push({ board: 3, paired: true, pairedAt: null, lastSeenAt: null, live: null });
    expect(await statusOf(draw())).toBe(400);
    await pair(2);
    await boards.unpair(ID, '1', 'alice');
    expect(await statusOf(draw())).toBe(400);
    await pair(1);
    expect(await statusOf(draw())).toBe('made');
  });
});

describe('from the draw to the winner', () => {
  it('fills in the tables, then the knockout, then has a champion', async () => {
    await create();
    const device = await pair(1);
    await pair(2);
    const drawn = await draw();

    expect(stored().groupStage!.groups).toEqual([['P1', 'P3', 'P5', 'P7', 'P9'], ['P2', 'P4', 'P6', 'P8']]);
    // 3 in the knockout, 10 in the group of 5 and 6 in the group of 4.
    expect(stored().results).toEqual(Array(19).fill(null));
    expect(stored()).toMatchObject({ status: 'inProgress', lines: [] });
    expect(stored()).not.toHaveProperty('players');
    expect(StoredTournamentSchema.parse(stored())).toEqual(stored());
    expect(drawn.groupStage!.groups.map(({ matches }) => matches.length)).toEqual([10, 6]);
    expect(await statusOf(draw())).toBe(400);
    expect(await boards.view(device)).toMatchObject({ state: 'next', match: { matchIndex: 3, top: 'P1', bottom: 'P3', round: 'Group 1 · Match 1 of 10' } });

    // The player in the lower seat wins each, but P9 beats P1, who still wins the group.
    for (const { matches } of groupsOf(stored().groupStage!, stored().results)) {
      for (const { match, top: a, bottom: b } of matches) {
        const isUpset = match.top === 'P1' && match.bottom === 'P9';
        await enter(match.index, a < b !== isUpset ? { top: 2, bottom: 0 } : { top: 1, bottom: 2 });
      }
    }
    const view = await service.find(ID, 'bob');
    expect(view.groupStage!.groups[0]!.table[0]).toMatchObject({ name: 'P1', won: 3, lost: 1 });
    expect(view.rounds[0]!.matches.map((match) => [match.top, match.bottom, match.schedule])).toEqual([
      ['P1', 'P4', { state: 'waiting', board: 1 }],
      ['P2', 'P3', { state: 'waiting', board: 2 }],
    ]);
    expect(await boards.view(device)).toMatchObject({ state: 'next', match: { matchIndex: 0, top: 'P1', bottom: 'P4', round: 'Semi-finals', bestOf: 5 } });

    await enter(0, { top: 3, bottom: 1 });
    await enter(1, { walkover: 'top' });
    const final = await enter(2, { top: 4, bottom: 2 });
    expect(final).toMatchObject({ status: 'complete', champion: 'P1' });
    expect(stored()).toMatchObject({ status: 'complete', champion: 'P1' });

    const champion = await new TournamentStatsService(repository, boardItems).champion(ID);
    expect(champion).toMatchObject({ name: 'P1', legsWon: 14, legsLost: 5, stats: null });
    expect(champion.run.map(({ round, opponent, isLost }) => [round, opponent, isLost])).toEqual([
      ['Group 1', 'P3', undefined],
      ['Group 1', 'P5', undefined],
      ['Group 1', 'P7', undefined],
      ['Group 1', 'P9', true],
      ['Semi-finals', 'P4', undefined],
      ['Final', 'P2', undefined],
    ]);
  });
});

describe('changing results', () => {
  /** Its groups finished, in the order of their seats. */
  const seedPlayed = async () => {
    const tournament = groupTournament();
    repository.store(groupTournament({ results: groupsPlayed(tournament) }));
    // Any save puts the knockout on the boards.
    await service.renamePlayer(ID, '0', 'alice', { name: 'Anna', expectedVersion: 1 });
  };
  const semis = async () => (await service.find(ID, 'bob')).rounds[0]?.matches.map((match) => `${match.top} v ${match.bottom}`);

  it('checks a group match against its own best of', async () => {
    repository.store(groupTournament());
    expect(await statusOf(enter(3, { top: 3, bottom: 1 }))).toBe(400);
    expect(await statusOf(enter(3, top))).toBe('made');
    expect(await statusOf(enter(3, null))).toBe('made');
    expect(await statusOf(enter(3, null))).toBe(400);
    expect(await statusOf(enter(15, top))).toBe(400);
    expect(await statusOf(enter(0, { top: 3, bottom: 1 }))).toBe(400);
  });

  it('can change who goes through, until the knockout starts (D24)', async () => {
    await seedPlayed();
    expect(await semis()).toEqual(['Anna v Fay', 'Eve v Bob']);
    // Bob against Cat, then cleared: there's no knockout without it, on the boards or off them.
    await enter(3, { top: 0, bottom: 2 });
    expect(await semis()).toEqual(['Anna v Fay', 'Eve v Cat']);
    expect(Object.keys(stored().scoring!.schedule)).toEqual(['0', '1']);
    await enter(3, null);
    expect(await semis()).toBeUndefined();
    expect(stored().scoring!.schedule).toEqual({ 3: { board: 1, state: 'waiting' } });
    await enter(3, top);

    await enter(0, { walkover: 'top' });
    expect(await statusOf(enter(3, { top: 0, bottom: 2 }))).toBe(400);
    await enter(0, null);
    await boards.start(await pair(2), '1', { firstThrower: 'top' });
    expect(await statusOf(enter(3, { top: 0, bottom: 2 }))).toBe(400);
    // Its own result can't be entered by hand either, while it's being played; the other can.
    expect(await statusOf(enter(1, { walkover: 'top' }))).toBe(400);
    expect(await statusOf(enter(0, { walkover: 'top' }))).toBe('made');
  });

  it('keeps the number of boards until the groups finish (D20)', async () => {
    repository.store(groupTournament());
    const setBoards = (boardCount: number) => service.setBoardCount(ID, 'alice', { boardCount, expectedVersion: stored().version });
    const hold = (index: number) => service.moveMatch(ID, String(index), 'alice', { to: 'hold', expectedVersion: stored().version });
    expect(await statusOf(setBoards(3))).toBe(400);
    await seedPlayed();
    expect(await statusOf(setBoards(1))).toBe('made');
    expect(Object.keys(stored().scoring!.schedule)).toEqual(['0']);
    expect(await statusOf(hold(0))).toBe('made');
    expect(await statusOf(hold(3))).toBe(400);
  });

  it('renames a player by their seat, in their group and the knockout', async () => {
    await seedPlayed();
    const rename = (seat: number, name: string) => service.renamePlayer(ID, String(seat), 'alice', { name, expectedVersion: stored().version });
    await rename(5, 'Faye');
    expect(stored().groupStage!.groups).toEqual([['Anna', 'Bob', 'Cat', 'Dan'], ['Eve', 'Faye', 'Gus', 'Hal']]);
    expect(stored().lines).toEqual([]);
    expect(await semis()).toEqual(['Anna v Faye', 'Eve v Bob']);
    expect(await statusOf(rename(5, 'bob'))).toBe(400);
    expect(await statusOf(rename(8, 'Ida'))).toBe(400);
  });

  it('leaves a knockout alone as it was', async () => {
    repository.store(storedTournament());
    await enter(0, { top: 3, bottom: 1 });
    expect(await statusOf(enter(3, top))).toBe(400);
    expect(stored()).toMatchObject({ results: [{ top: 3, bottom: 1 }, null, null] });
  });
});

describe('running the groups on boards', () => {
  const seed = (change: Partial<StoredTournament> = {}, stage: Partial<GroupStage> = {}) =>
    repository.store(refreshGroups(groupTournament(change, stage) as GroupTournament));
  const version = () => ({ expectedVersion: stored().version });
  const bull = (group: string, seats: number[], subject = 'alice') => service.recordBull(ID, group, subject, { seats, ...version() });
  const marker = (index: number, seat: number | 'volunteer', subject = 'alice') =>
    service.chooseMarker(ID, String(index), subject, { marker: seat, ...version() });
  const remove = (seat: number, subject = 'alice') => service.removePlayer(ID, String(seat), subject, version());
  const move = (index: number, to: 'hold' | 'queue' | { board: number }) => service.moveMatch(ID, String(index), 'alice', { to, ...version() });
  const start = async (device: string, index: number) => {
    const view = await boards.start(device, String(index), { firstThrower: 'top' });
    if (view.state !== 'live') throw new Error(view.state);
    return view;
  };
  const groups = async () => (await service.find(ID, 'bob')).groupStage!.groups;
  /** Every match played but that Cat beat Ann, so Ann, Bob and Cat beat each other in a circle. */
  const circle = () => groupsPlayed(groupTournament()).with(7, { top: 0, bottom: 2 });

  it('tells a board who marks its match, and what is next', async () => {
    seed();
    const device = await pair(1);
    const next = { top: 'Ann', bottom: 'Dan', marker: { kind: 'player', seat: 2, name: 'Cat' } };
    const calls = { marker: { kind: 'player', seat: 0, name: 'Ann' }, upNext: next };
    expect(await boards.view(device)).toMatchObject({ state: 'next', match: { top: 'Bob', bottom: 'Cat', round: 'Group 1 · Match 1 of 6' }, ...calls });
    expect(await start(device, 3)).toMatchObject(calls);
    expect(await boards.view(device)).toMatchObject({ state: 'live', ...calls });
    repository.store(refreshGroups(groupTournament({ results: groupsPlayed(groupTournament()).with(8, null) }) as GroupTournament));
    expect(await boards.view(await pair(1))).toMatchObject({ state: 'next', match: { matchIndex: 8 }, upNext: null });
  });

  it("puts a board's result and darts into the table, and only the matches a board scored", async () => {
    seed();
    const device = await pair(1);
    const { matchState } = await start(device, 3);
    // Being played, it can't be entered by hand.
    expect(await statusOf(enter(3, top))).toBe(400);
    await boards.save(device, '3', afterLegs(matchState, 'top', 'top'));
    expect(stored().groupStage).toMatchObject({ finished: [3], totals: { 3: { top: [1002, 18], bottom: [240, 12] } }, markers: { 3: 0 } });
    expect(StoredTournamentSchema.parse(stored())).toEqual(stored());
    expect((await groups())[0]!.table.map(({ name, average }) => [name, average])).toEqual([['Bob', 167], ['Ann', null], ['Dan', null], ['Cat', 60]]);
    expect(await boards.view(device)).toMatchObject({ state: 'next', match: { matchIndex: 4 } });
    // Replaced by hand, its darts are gone with its stats.
    await enter(3, { top: 1, bottom: 2 });
    expect(stored().groupStage!.totals).toEqual({});
    expect((await groups())[0]!.table[0]).toMatchObject({ name: 'Cat', average: null });
  });

  it("doesn't count a knockout match's darts", async () => {
    seed({ results: groupsPlayed(groupTournament()) });
    const device = await pair(1);
    const { matchState } = await start(device, 0);
    await boards.save(device, '0', afterLegs(matchState, 'top', 'top', 'top'));
    expect(stored().results[0]).toEqual({ top: 3, bottom: 0 });
    expect(stored().groupStage!.totals).toEqual({});
  });

  it('counts two boards that finish at the same moment', async () => {
    seed();
    const [one, two] = [await pair(1), await pair(2)];
    const [first, second] = [await start(one, 3), await start(two, 9)];
    boardItems.beforeSaves.push(() => boards.save(two, '9', afterLegs(second.matchState, 'bottom', 'bottom')));
    await boards.save(one, '3', afterLegs(first.matchState, 'top', 'top'));
    expect(stored().results[3]).toEqual({ top: 2, bottom: 0 });
    expect(stored().results[9]).toEqual({ top: 0, bottom: 2 });
    expect(stored().groupStage!.finished).toEqual([9, 3]);
    expect(Object.keys(stored().groupStage!.totals)).toEqual(['3', '9']);
  });

  it('moves a match to a board whose group has finished, and stops a live one', async () => {
    seed({ results: groupsPlayed(groupTournament()).fill(null, 3, 9) });
    expect(await statusOf(move(4, { board: 1 }))).toBe('made');
    // Ann v Bob, while Ann is on board 1; then Bob v Cat.
    expect(await statusOf(move(5, { board: 2 }))).toBe(400);
    await move(3, { board: 2 });
    expect(stored().scoring!.schedule).toEqual({ 3: { board: 2, state: 'waiting' }, 4: { board: 1, state: 'waiting' } });
    await start(await pair(2), 3);
    await move(3, 'hold');
    expect(stored().scoring).toMatchObject({ held: [3], schedule: { 4: { board: 1 } } });
    expect(await statusOf(move(9, 'hold'))).toBe(400);
  });

  it('settles a tie with nearest the bull, until the knockout starts (D35-D37)', async () => {
    seed({ results: circle() });
    expect((await groups()).map(({ level }) => level)).toEqual([[[0, 1, 2]], []]);
    expect((await service.find(ID, 'bob')).rounds).toEqual([]);
    for (const [group, seats] of [['1', [0, 1]], ['1', [0, 1, 1]], ['1', [0, 1, 3]], ['2', [0, 1, 2]], ['0', [0, 1, 2]], ['3', [0, 1, 2]], ['1', []]] as const) {
      expect(await statusOf(bull(group, [...seats])), `${group}: ${seats}`).toBe(400);
    }
    expect(await statusOf(bull('1', [2, 0, 1], 'bob'))).toBe(403);
    const names = (view: Awaited<ReturnType<typeof bull>>) => view.rounds[0]!.matches.map((match) => `${match.top} v ${match.bottom}`);
    const view = await bull('1', [2, 0, 1]);
    expect(names(view)).toEqual(['Cat v Fay', 'Eve v Ann']);
    expect(view.groupStage!.groups[0]).toMatchObject({ level: [], table: [{ name: 'Cat', isByBull: true }, { name: 'Ann' }, { name: 'Bob' }, { name: 'Dan', isByBull: false }] });
    // Changed: the last one counts.
    expect(names(await bull('1', [1, 2, 0]))).toEqual(['Bob v Fay', 'Eve v Cat']);
    expect(stored().groupStage!.bulls).toEqual([[1, 2, 0]]);
    await enter(0, { walkover: 'top' });
    expect(await statusOf(bull('1', [2, 0, 1]))).toBe(400);
  });

  it('keeps the bull of each group', async () => {
    // Eve, Fay and Gus in a circle too: Eve v Gus is match 13.
    seed({ results: circle().with(13, { top: 0, bottom: 2 }) });
    await bull('1', [2, 0, 1]);
    const view = await bull('2', [6, 5, 4]);
    expect(stored().groupStage!.bulls).toEqual([[2, 0, 1], [6, 5, 4]]);
    expect(view.groupStage!.groups.map(({ bulls }) => bulls)).toEqual([[[2, 0, 1]], [[6, 5, 4]]]);
    expect(view.rounds[0]!.matches[0]).toMatchObject({ top: 'Cat', bottom: 'Fay' });
  });

  it('lets the director choose a marker for a match that is ready or live (D45)', async () => {
    seed();
    await start(await pair(1), 3);
    const view = await marker(3, 3);
    expect(view.groupStage!.groups[0]!.matches[0]!.marker).toEqual({ kind: 'player', seat: 3, name: 'Dan' });
    await marker(3, 'volunteer');
    expect(stored().groupStage!.markers[3]).toBe('volunteer');
    expect(await statusOf(marker(3, 1))).toBe(400);
    expect(await statusOf(marker(3, 8))).toBe(400);
    expect(await statusOf(marker(3, 3, 'bob'))).toBe(403);
    expect(await statusOf(marker(15, 'volunteer'))).toBe(400);
    // The knockout isn't known yet; and nobody can mark what's been played.
    expect(await statusOf(marker(0, 'volunteer'))).toBe(400);
    await enter(4, top);
    expect(await statusOf(marker(4, 'volunteer'))).toBe(400);
  });

  it("removes a player, whose matches then don't count for anyone (D15)", async () => {
    seed({ results: groupsPlayed(groupTournament()).with(8, null) });
    // Dan, who lost to Ann and Cat, and has still to play Bob.
    const view = await remove(3);
    const [group] = view.groupStage!.groups;
    expect(group!.table.map(({ name, played, points }) => [name, played, points])).toEqual([['Ann', 2, 4], ['Bob', 2, 2], ['Cat', 2, 0]]);
    expect(group!.removed).toEqual([{ seat: 3, name: 'Dan' }]);
    expect(group!.matches.map(({ state }) => state)).toEqual(['played', 'void', 'played', 'void', 'played', 'void']);
    expect(group!.matches[1]).toMatchObject({ result: null, winner: null });
    // With nothing left to play, the knockout is decided. Cat is now last in Group 1.
    expect(view.rounds[0]!.matches.map((match) => match.marker)).toMatchObject([{ name: 'Hal' }, { name: 'Cat' }]);
    expect(await statusOf(enter(4, top))).toBe(400);
    expect(await statusOf(remove(3))).toBe(400);
    expect(await statusOf(remove(8))).toBe(400);
    expect(await statusOf(remove(2, 'bob'))).toBe(403);
    // Then only two are left, and both go through.
    expect(await statusOf(remove(2))).toBe('made');
    expect(await statusOf(remove(1))).toBe(400);
    await enter(0, { walkover: 'top' });
    expect(await statusOf(remove(7))).toBe(400);
  });

  it("doesn't remove a player whose match is live, but can remove its marker", async () => {
    seed();
    await start(await pair(1), 3);
    expect(await statusOf(remove(1))).toBe(400);
    expect(await statusOf(remove(2))).toBe(400);
    await remove(0);
    expect(stored().groupStage!.markers[3]).toBe(3);
    expect(stored().scoring!.schedule[3]).toMatchObject({ state: 'live' });
  });

  it("leaves a removed player's matches out of the winner's run", async () => {
    seed({ results: groupsPlayed(groupTournament()) });
    await remove(3);
    await enter(0, { top: 3, bottom: 0 });
    await enter(1, { top: 3, bottom: 0 });
    await enter(2, { top: 3, bottom: 0 });
    const champion = await new TournamentStatsService(repository, boardItems).champion(ID);
    expect(champion.run.map(({ round, opponent }) => [round, opponent])).toEqual([['Group 1', 'Bob'], ['Group 1', 'Cat'], ['Semi-finals', 'Fay'], ['Final', 'Eve']]);
  });

  it('reads a tournament stored before any of this was', () => {
    const { groupStage, ...tournament } = groupTournament();
    const { removed, bulls, markers, finished, totals, ...before } = groupStage!;
    expect({ removed, bulls, markers, finished, totals }).toEqual({ removed: [], bulls: [], markers: {}, finished: [], totals: {} });
    expect(StoredTournamentSchema.parse({ ...tournament, groupStage: before })).toEqual(groupTournament());
  });

  it('lists the matches of each group that have finished, in order, and what its board plays next', async () => {
    seed();
    const of = async () => (await groups()).map(({ finished, next }) => ({ finished, next }));
    // 3 and 9 are on the boards.
    expect(await of()).toEqual([{ finished: [], next: 4 }, { finished: [], next: 10 }]);
    for (const index of [5, 9, 3]) await enter(index, top);
    expect(await of()).toEqual([{ finished: [5, 3], next: 6 }, { finished: [9], next: 11 }]);
    // Ann, who won match 5, is removed: it doesn't count.
    await remove(0);
    expect((await of())[0]).toEqual({ finished: [3], next: 8 });
    repository.store(refreshGroups(groupTournament({ results: groupsPlayed(groupTournament()) }) as GroupTournament));
    expect((await of()).map(({ next }) => next)).toEqual([null, null]);
  });

  it('is only for a tournament with groups', async () => {
    repository.store(storedTournament());
    expect(await statusOf(bull('1', [0, 1]))).toBe(400);
    expect(await statusOf(marker(0, 'volunteer'))).toBe(400);
    expect(await statusOf(remove(0))).toBe(400);
  });

  it('is asked for seats that could be', () => {
    const seats = (value: unknown) => RecordBullRequestSchema.safeParse({ seats: value, expectedVersion: 1 }).success;
    expect([[0, 47], [], [48], [-1], [0.5], Array(49).fill(0)].map(seats)).toEqual([true, true, false, false, false, false]);
    const chosen = (value: unknown) => ChooseMarkerRequestSchema.safeParse({ marker: value, expectedVersion: 1 }).success;
    expect([0, 47, 'volunteer', 48, 'Ann', null].map(chosen)).toEqual([true, true, true, false, false, false]);
  });
});
