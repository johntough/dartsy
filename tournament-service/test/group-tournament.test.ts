import { hashCode } from '@dartsy/shared/creation-codes';
import type { HttpError } from '@dartsy/shared/http';
import { beforeEach, describe, expect, it } from 'vitest';
import { BoardService } from '../src/board-service';
import {
  CreateTournamentRequestSchema,
  EditTournamentRequestSchema,
  StoredTournamentSchema,
  TournamentService,
} from '../src/tournament';
import { groupsOf } from '../src/tournament-matches';
import { TournamentStatsService } from '../src/tournament-stats';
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
    expect(canCreate({ players: players(7) })).toBe(false);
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
    // Nothing goes on a board until the knockout, yet.
    expect(await boards.view(device)).toMatchObject({ state: 'waiting' });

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
    expect(stored().scoring!.schedule).toEqual({});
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

  it('keeps the number of boards until the groups finish (D20), and group matches off them', async () => {
    repository.store(groupTournament());
    const setBoards = (boardCount: number) => service.setBoardCount(ID, 'alice', { boardCount, expectedVersion: stored().version });
    const hold = (index: number) => service.moveMatch(ID, String(index), 'alice', { to: 'hold', expectedVersion: stored().version });
    expect(await statusOf(setBoards(3))).toBe(400);
    expect(await statusOf(hold(3))).toBe(400);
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
