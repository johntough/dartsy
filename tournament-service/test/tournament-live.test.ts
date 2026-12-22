import type { HttpError } from '@dartsy/shared/http';
import type { MatchState } from '@dartsy/shared/match-state';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardService } from '../src/board-service';
import type { Scoring, StoredTournament } from '../src/tournament-bracket';
import { LIVE_READS, LiveMatchService } from '../src/tournament-live';
import { FakeBoardRepository, FakeTournamentRepository, scoringOf, storedTournament, tournamentId } from './fakes';
import { afterLegs } from './played-match';

const ID = tournamentId(1);
const waiting = (board: number) => ({ board, state: 'waiting' as const });
const visit = (score: number) => ({ score, dartsAtDouble: 0 });
const ann = { matchIndex: 0, top: 'Ann', bottom: 'Bob', round: 'Semi-finals', bestOf: 5, startingScore: 501 };

let tournaments: FakeTournamentRepository;
let boards: FakeBoardRepository;
let devices: BoardService;
let service: LiveMatchService;

beforeEach(() => {
  tournaments = new FakeTournamentRepository();
  boards = new FakeBoardRepository(tournaments);
  devices = new BoardService(tournaments, boards, async () => {});
  service = new LiveMatchService(tournaments, boards);
});

/** Four players with live viewing on two boards, both first matches waiting. */
const seed = (scoring: Partial<Scoring> = {}, change: Partial<StoredTournament> = {}) =>
  tournaments.create(
    storedTournament({ scoring: scoringOf({ liveViewing: true, schedule: { 0: waiting(1), 1: waiting(2) }, ...scoring }), ...change }),
  );
const item = (board: number) => tournaments.boardItems.get(ID)!.find((found) => found.board === board)!;
const statusOf = (request: Promise<unknown>) => request.then(() => undefined, (error: HttpError) => error.statusCode);

async function pair(board: number): Promise<string> {
  const { pairing } = await devices.offerPairing(ID, String(board), 'alice');
  return `Board ${(await devices.pair(pairing)).token}`;
}
async function start(device: string, index: number): Promise<MatchState> {
  const view = await devices.start(device, String(index), { firstThrower: 'top' });
  if (view.state !== 'live') throw new Error(`not live: ${view.state}`);
  return view.matchState;
}

describe('LiveMatchService.view (tournament-live-viewing, D8)', () => {
  it('gives a match on a board that has not started', async () => {
    await seed();
    expect(await service.view(ID, '0')).toEqual({ state: 'waiting', board: 1, match: ann });
  });

  it('gives a match not on a board as pending: its players once they are known', async () => {
    await seed({ schedule: { 0: waiting(1) }, held: [1] });

    expect(await service.view(ID, '1')).toEqual({ state: 'pending', board: null, match: { ...ann, matchIndex: 1, top: 'Cat', bottom: 'Dan' } });
    expect(await service.view(ID, '2')).toEqual({ state: 'pending', board: null, match: null });
  });

  it("gives no players for a match until both are known", async () => {
    for (const results of [[{ top: 3, bottom: 0 }, null, null], [null, { top: 3, bottom: 0 }, null]]) {
      tournaments.tournaments.clear();
      await seed({ schedule: {} }, { results });
      expect(await service.view(ID, '2'), JSON.stringify(results)).toEqual({ state: 'pending', board: null, match: null });
    }
  });

  it('gives a live match as of its last leg, with the leg under way once a visit is sent', async () => {
    await seed();
    const device = await pair(1);
    const match = await start(device, 0);
    expect(await service.view(ID, '0')).toEqual({
      state: 'live',
      board: 1,
      match: ann,
      attempt: 2,
      legsPlayed: 0,
      seq: 0,
      matchState: match,
      currentLeg: null,
    });

    const leg = { starter: 'top' as const, visits: { top: [visit(60)], bottom: [visit(45)] } };
    await devices.saveVisits(device, '0', { attempt: 2, legs: { top: 0, bottom: 0 }, seq: 7, ...leg });
    expect(await service.view(ID, '0')).toMatchObject({ state: 'live', legsPlayed: 0, seq: 7, currentLeg: leg });

    const one = afterLegs(match, 'top');
    await devices.save(device, '0', one);
    expect(await service.view(ID, '0')).toMatchObject({ legsPlayed: 1, seq: 0, currentLeg: null, matchState: { legs: [{}] } });
  });

  it("leaves out a leg the board has from another point of the match: they're stored apart", async () => {
    await seed();
    const device = await pair(1);
    await start(device, 0);
    await devices.saveVisits(device, '0', {
      attempt: 2,
      legs: { top: 0, bottom: 0 },
      seq: 1,
      starter: 'top',
      visits: { top: [visit(60)], bottom: [] },
    });
    const live = item(1).live!;

    for (const change of [{ legs: { top: 1, bottom: 0 } }, { legs: { top: 0, bottom: 1 } }, { attempt: 9 }, { matchIndex: 1 }]) {
      item(1).live = { ...live, ...change };
      expect(await service.view(ID, '0'), JSON.stringify(change)).toMatchObject({ seq: 0, currentLeg: null });
    }
    item(1).live = null;
    expect(await service.view(ID, '0')).toMatchObject({ state: 'live', currentLeg: null });
    tournaments.boardItems.set(ID, []);
    expect(await service.view(ID, '0')).toMatchObject({ state: 'live', currentLeg: null });
  });

  it("gives the leg from the match's own board", async () => {
    await seed();
    const [one, two] = [await pair(1), await pair(2)];
    await start(one, 0);
    await start(two, 1);
    const leg = (score: number) => ({ starter: 'top' as const, visits: { top: [visit(score)], bottom: [] } });
    await devices.saveVisits(one, '0', { attempt: 2, legs: { top: 0, bottom: 0 }, seq: 1, ...leg(26) });
    await devices.saveVisits(two, '1', { attempt: 3, legs: { top: 0, bottom: 0 }, seq: 1, ...leg(41) });

    expect(await service.view(ID, '1')).toMatchObject({ board: 2, currentLeg: leg(41) });
    expect(await service.view(ID, '0')).toMatchObject({ board: 1, currentLeg: leg(26) });
  });

  it("reads again if the match isn't the attempt the tournament has live, and gives up with a 500", async () => {
    await seed();
    await start(await pair(1), 0);
    const find = boards.findMatch.bind(boards);
    const another = async (id: string, index: number) => ({ ...(await find(id, index))!, attempt: 9 });
    const finished = async (id: string, index: number) => ({ ...(await find(id, index))!, status: 'complete' as const });
    const reads = vi.spyOn(boards, 'findMatch').mockImplementationOnce(another).mockImplementationOnce(finished);

    expect(await service.view(ID, '0')).toMatchObject({ state: 'live', attempt: 2 });
    expect(reads).toHaveBeenCalledTimes(3);

    reads.mockClear().mockResolvedValue(undefined);
    await expect(service.view(ID, '0')).rejects.toThrow(`Match 0 of tournament ${ID} kept changing as it was read`);
    expect(reads).toHaveBeenCalledTimes(LIVE_READS);
    expect(LIVE_READS).toBe(3);
  });

  it('gives a finished match with its stats, or without if its result was entered by hand', async () => {
    await seed();
    const device = await pair(1);
    const match = await start(device, 0);
    const won = afterLegs(match, 'top', 'top', 'top');
    await devices.save(device, '0', won);
    await tournaments.replace({ ...tournaments.tournaments.get(ID)!, results: [{ top: 3, bottom: 0 }, { walkover: 'top' }, null], version: 4 }, 3);

    expect(await service.view(ID, '0')).toEqual({
      state: 'complete',
      board: null,
      match: ann,
      matchState: (await boards.findMatch(ID, 0))!.match,
    });
    expect(await service.view(ID, '1')).toEqual({ state: 'complete', board: null, match: { ...ann, matchIndex: 1, top: 'Cat', bottom: 'Dan' }, matchState: null });
  });

  it('gives no stats for a match whose stats are gone, corrected since the tournament was read', async () => {
    await seed({ scored: [0] }, { results: [{ top: 3, bottom: 0 }, null, null] });
    expect(await service.view(ID, '0')).toMatchObject({ state: 'complete', matchState: null });
  });

  it('is a 404 for a tournament without live viewing, or none, and a 400 for a match it does not have', async () => {
    await tournaments.create(storedTournament({ tournamentId: tournamentId(2), scoring: scoringOf() }));
    await tournaments.create(storedTournament({ tournamentId: tournamentId(3) }));
    await seed();

    expect(await statusOf(service.view(tournamentId(2), '0'))).toBe(404);
    expect(await statusOf(service.view(tournamentId(3), '0'))).toBe(404);
    expect(await statusOf(service.view(tournamentId(4), '0'))).toBe(404);
    expect(await statusOf(service.view(ID, '3'))).toBe(400);
    expect(await statusOf(service.view(ID, 'x'))).toBe(400);
  });
});
