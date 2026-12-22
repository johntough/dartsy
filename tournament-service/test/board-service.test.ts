import { HttpError } from '@dartsy/shared/http';
import type { MatchState } from '@dartsy/shared/match-state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardService, RETRY_PAUSES_MS, SEEN_EVERY_MS } from '../src/board-service';
import { logger } from '../src/config';
import { TournamentService } from '../src/tournament';
import type { Scoring, StoredTournament } from '../src/tournament-bracket';
import {
  FakeBoardRepository,
  FakeTournamentRepository,
  RecordingPublisher,
  scoringOf,
  storedTournament,
  tournamentId,
  undrawnTournament,
} from './fakes';
import { afterLegs } from './played-match';

const ID = tournamentId(1);
const START = Date.parse('2026-12-18T19:00:00.000Z');
const waiting = (board: number) => ({ board, state: 'waiting' as const });
const win = { top: 3, bottom: 0 };

let tournaments: FakeTournamentRepository;
let boards: FakeBoardRepository;
let organiser: TournamentService;
let service: BoardService;
let now: number;
let pauses: number[];

beforeEach(() => {
  tournaments = new FakeTournamentRepository();
  boards = new FakeBoardRepository(tournaments);
  now = START;
  pauses = [];
  organiser = new TournamentService(tournaments, () => 0, () => new Date(now));
  service = new BoardService(tournaments, boards, async (most) => void pauses.push(most), () => new Date(now));
  vi.spyOn(logger, 'info');
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** Four players on two boards, both first matches waiting. */
const seed = (scoring: Partial<Scoring> = {}, change: Partial<StoredTournament> = {}) =>
  tournaments.create(storedTournament({ scoring: scoringOf({ schedule: { 0: waiting(1), 1: waiting(2) }, ...scoring }), ...change }));
const stored = () => tournaments.tournaments.get(ID)!;
const item = (board: number) => tournaments.boardItems.get(ID)!.find((found) => found.board === board)!;
const events = () => vi.mocked(logger.info).mock.calls.map(([, fields]) => (fields as { event: string }).event);

async function pair(board: number): Promise<string> {
  const { pairing } = await service.offerPairing(ID, String(board), 'alice');
  return `Board ${(await service.pair(pairing)).token}`;
}
async function start(device: string, index: number): Promise<MatchState> {
  const view = await service.start(device, String(index), { firstThrower: 'top' });
  if (view.state !== 'live') throw new Error(`not live: ${view.state}`);
  return view.matchState;
}
const statusOf = (request: Promise<unknown>) => request.then(() => undefined, (error: HttpError) => error.statusCode);

describe('pairing', () => {
  it('gives the creator a code for two minutes, which a device swaps for a token once', async () => {
    await seed();

    const { pairing, expiresAt } = await service.offerPairing(ID, '2', 'alice');
    expect(pairing.startsWith(`${ID}.2.`)).toBe(true);
    expect(expiresAt).toBe('2026-12-18T19:02:00.000Z');
    const { token } = await service.pair(pairing);

    expect(await service.view(`Board ${token}`)).toMatchObject({ board: 2, state: 'next' });
    expect(await statusOf(service.pair(pairing))).toBe(401);
    expect(events()).toContain('board_paired');
  });

  it('refuses a code that is malformed, for another board, or expired', async () => {
    await seed();
    const { pairing } = await service.offerPairing(ID, '1', 'alice');

    expect(await statusOf(service.pair('nonsense'))).toBe(401);
    expect(boards.calls).toEqual(['offerPairing']);
    expect(await statusOf(service.pair(pairing.replace('.1.', '.2.')))).toBe(401);
    now += 120_000;
    expect(await statusOf(service.pair(pairing))).toBe(401);
  });

  it('cuts off the old device when a new one is paired, and any when the board is unpaired', async () => {
    await seed();
    const first = await pair(1);
    const second = await pair(1);

    expect(await statusOf(service.view(first))).toBe(401);
    expect(await statusOf(service.view(second))).toBeUndefined();
    expect(events()).not.toContain('board_unpaired');
    await service.unpair(ID, '1', 'alice');
    expect(await statusOf(service.view(second))).toBe(401);
    expect(events()).toContain('board_unpaired');
  });

  it("is the creator's only, for boards of a scored tournament that has matches to play", async () => {
    await seed({ schedule: { 0: { board: 4, state: 'live', attempt: 2 } } });
    await tournaments.create(storedTournament({ tournamentId: tournamentId(2) }));
    await tournaments.create(storedTournament({ tournamentId: tournamentId(3), scoring: scoringOf(), status: 'complete', champion: 'Ann', results: [win, win, win] }));
    const offer = (id: string, board: string, subject = 'alice') => statusOf(service.offerPairing(id, board, subject));
    const unpair = (id: string, board: string, subject = 'alice') => statusOf(service.unpair(id, board, subject));

    expect(await offer(ID, '1', 'bob')).toBe(403);
    expect(await unpair(ID, '1', 'bob')).toBe(403);
    expect(await offer(tournamentId(9), '1')).toBe(404);
    expect(await unpair(tournamentId(9), '1')).toBe(404);
    expect(await offer(tournamentId(2), '1')).toBe(400);
    expect(await unpair(tournamentId(2), '1')).toBe(400);
    expect(await offer(tournamentId(3), '1')).toBe(400);
    for (const board of ['0', '9', 'x']) {
      expect(await offer(ID, board), board).toBe(400);
      expect(await unpair(ID, board), board).toBe(400);
    }
    expect(await unpair(ID, '8')).toBeUndefined();
    expect(await offer(ID, '3')).toBe(400);
    // Closed, but still playing its last match.
    expect(await offer(ID, '4')).toBeUndefined();
  });

  it('reads the tournament as it is now, as the board may only just have been opened', async () => {
    await seed();
    const device = await pair(1);
    await service.view(device);
    expect(tournaments.finds.map(({ consistent }) => consistent)).toEqual([true, true]);
  });

  it('goes by the system clock by default', async () => {
    await seed();
    const { expiresAt } = await new BoardService(tournaments, boards, async () => {}).offerPairing(ID, '1', 'alice');
    expect(Math.abs(Date.parse(expiresAt) - Date.now() - 120_000)).toBeLessThan(10_000);
  });

  it('keeps no code or token anywhere, nor logs one', async () => {
    const lines = vi.spyOn(logger, 'info');
    const warnings = vi.spyOn(logger, 'warn');
    await seed();
    const { pairing } = await service.offerPairing(ID, '1', 'alice');
    const { token } = await service.pair(pairing);
    const error = await service.pair(pairing).catch((thrown: Error) => thrown.message);

    const everything = boards.stored() + JSON.stringify([lines.mock.calls, warnings.mock.calls]) + String(error);
    expect(everything).toContain(ID);
    for (const secret of [pairing, token].map((text) => text.split('.')[2]!)) expect(everything).not.toContain(secret);
  });
});

describe('the token', () => {
  it('is checked before anything is read if it is malformed', async () => {
    const requests = [
      () => service.view(undefined),
      () => service.view('Bearer user'),
      () => service.start('Board x', '0', { firstThrower: 'top' }),
      () => service.save('Board x', '0', {} as MatchState),
    ];

    for (const request of requests) expect(await statusOf(request())).toBe(401);

    expect(boards.calls).toEqual([]);
    expect(tournaments.finds).toEqual([]);
  });

  it('is good only for its own board of its own tournament', async () => {
    await seed();
    await tournaments.create(storedTournament({ tournamentId: tournamentId(2), scoring: scoringOf() }));
    const device = await pair(1);
    await pair(2);

    expect(await statusOf(service.view(device.replace('.1.', '.2.')))).toBe(401);
    expect(await statusOf(service.view(device.replace('.1.', '.3.')))).toBe(401);
    expect(await statusOf(service.view(device.replace(ID, tournamentId(2))))).toBe(401);
    expect(await statusOf(service.start(device, '1', { firstThrower: 'top' }))).toBe(409);
  });

  it('dies with its tournament', async () => {
    await seed();
    const device = await pair(1);
    tournaments.tournaments.delete(ID);
    expect(await statusOf(service.view(device))).toBe(401);
  });

  it('is checked again on every try, so unpairing stops a save that was about to be retried', async () => {
    await seed();
    const device = await pair(1);
    const match = await start(device, 0);
    boards.beforeSaves.push(() => service.unpair(ID, '1', 'alice'));

    expect(await statusOf(service.save(device, '0', afterLegs(match, 'top')))).toBe(401);
  });
});

describe('view', () => {
  it('shows the match waiting on the board, then the match being played', async () => {
    await seed();
    const device = await pair(2);

    const match = { matchIndex: 1, top: 'Cat', bottom: 'Dan', round: 'Semi-finals', bestOf: 5, startingScore: 501 };
    expect(await service.view(device)).toEqual({ tournamentName: 'Friday Knockout', board: 2, liveViewing: false, state: 'next', match });
    const state = await start(device, 1);
    expect(await service.view(device)).toEqual({ tournamentName: 'Friday Knockout', board: 2, liveViewing: false, state: 'live', match, matchState: state });
  });

  it('says when its visits are to be sent for viewers, whatever it shows (tournament-live-viewing, D4)', async () => {
    await seed({ liveViewing: true, schedule: { 0: waiting(1) }, held: [1] });
    const [one, two] = [await pair(1), await pair(2)];

    expect(await service.view(one)).toMatchObject({ state: 'next', liveViewing: true });
    expect(await service.view(two)).toMatchObject({ state: 'waiting', liveViewing: true });
    expect(await service.start(one, '0', { firstThrower: 'top' })).toMatchObject({ state: 'live', liveViewing: true });
    expect(await service.start(one, '0', { firstThrower: 'top' })).toMatchObject({ state: 'live', liveViewing: true });
    expect(await service.view(one)).toMatchObject({ state: 'live', liveViewing: true });
  });

  it('says what a board without a match is waiting for', async () => {
    await seed({ schedule: { 0: waiting(1) }, held: [1] });
    const [one, two] = [await pair(1), await pair(2)];

    expect(await service.view(two)).toEqual({ tournamentName: 'Friday Knockout', board: 2, liveViewing: false, state: 'waiting' });
    stored().scoring!.boardCount = 1;
    expect(await service.view(two)).toMatchObject({ state: 'closed' });
    expect(await service.view(one)).toMatchObject({ state: 'next' });
  });

  it('works before the draw, so the room can be set up first', async () => {
    await tournaments.create(undrawnTournament({ scoring: scoringOf() }));
    expect(await service.view(await pair(1))).toMatchObject({ state: 'notDrawn' });
  });

  it('notes the device as seen, at most once a minute', async () => {
    await seed();
    const device = await pair(1);

    now += SEEN_EVERY_MS - 1;
    await service.view(device);
    expect(boards.calls).not.toContain('seen');
    now += 1;
    await service.view(device);
    expect(item(1).lastSeenAt).toBe('2026-12-18T19:01:00.000Z');
    item(1).lastSeenAt = null;
    await service.view(device);
    expect(item(1).lastSeenAt).toBe('2026-12-18T19:01:00.000Z');
  });

  it('reads again if the match changed between reading the tournament and the match', async () => {
    await seed();
    const device = await pair(1);
    await start(device, 0);
    pauses = [];
    const find = boards.findMatch.bind(boards);
    const replaced = async (id: string, index: number) => ({ ...(await find(id, index))!, attempt: 9 });
    vi.spyOn(boards, 'findMatch').mockResolvedValueOnce(undefined).mockImplementationOnce(replaced);

    expect(await service.view(device)).toMatchObject({ state: 'live' });
    expect(pauses).toEqual(RETRY_PAUSES_MS.slice(0, 3));
  });
});

describe('start', () => {
  it('makes the waiting match live, for the bracket too, with a new attempt each time', async () => {
    await seed();
    const device = await pair(1);

    const view = await service.start(device, '0', { firstThrower: 'bottom' });

    expect(view).toMatchObject({ state: 'live', board: 1, tournamentName: 'Friday Knockout', match: { top: 'Ann', bottom: 'Bob' } });
    expect(view).toMatchObject({ matchState: { matchId: `${ID}:0:2`, currentTurnPlayerSubject: 'bottom' } });
    expect(stored()).toMatchObject({ version: 2, scoring: { schedule: { 0: { board: 1, state: 'live', attempt: 2 }, 1: waiting(2) } } });
    expect(events()).toContain('board_match_started');
    expect((await organiser.find(ID, 'bob')).rounds[0]!.matches[0]!.schedule).toEqual({ state: 'live', board: 1, legs: { top: 0, bottom: 0 } });

    await organiser.moveMatch(ID, '0', 'alice', { to: 'hold', expectedVersion: 2 });
    await organiser.moveMatch(ID, '0', 'alice', { to: { board: 1 }, expectedVersion: 3 });
    expect((await start(device, 0)).matchId).toBe(`${ID}:0:5`);
  });

  it('gives a match already started as it is, so a resend or a second tap does no harm', async () => {
    await seed();
    const device = await pair(1);
    const match = await start(device, 0);
    await service.save(device, '0', afterLegs(match, 'top'));

    const again = await service.start(device, '0', { firstThrower: 'bottom' });

    expect(again).toMatchObject({ state: 'live', matchState: { matchId: match.matchId, legs: [{}] } });
    expect(stored().version).toBe(2);
  });

  it("is a 409 for a match that isn't on the board, and a 400 for one that doesn't exist", async () => {
    await seed({ schedule: { 0: waiting(1) }, held: [1] });
    const device = await pair(2);

    expect(await statusOf(service.start(device, '0', { firstThrower: 'top' }))).toBe(409);
    expect(await statusOf(service.start(device, '1', { firstThrower: 'top' }))).toBe(409);
    expect(await statusOf(service.start(device, '3', { firstThrower: 'top' }))).toBe(400);
  });

  it('is made again from the new version if another change gets in first', async () => {
    await seed();
    const device = await pair(1);
    boards.beforeSaves.push(async () => void (await organiser.setBoardCount(ID, 'alice', { boardCount: 3, expectedVersion: 1 })));

    expect((await start(device, 0)).matchId).toBe(`${ID}:0:3`);

    expect(stored()).toMatchObject({ version: 3, scoring: { boardCount: 3, schedule: { 0: { state: 'live', attempt: 3 } } } });
    expect(events().filter((event) => event === 'board_match_started')).toHaveLength(1);
  });
});

describe('save', () => {
  it('keeps each leg without touching the tournament', async () => {
    await seed();
    const device = await pair(1);
    const match = await start(device, 0);
    now += 5 * 60_000;

    await service.save(device, '0', afterLegs(match, 'top', 'bottom'));

    expect(stored().version).toBe(2);
    expect(item(1)).toMatchObject({ lastSeenAt: new Date(now).toISOString(), live: { legs: { top: 1, bottom: 1 } } });
    expect(await service.view(device)).toMatchObject({ state: 'live', matchState: { legs: [{}, {}] } });
    expect(events()).not.toContain('board_match_completed');
  });

  it('puts the result in the bracket with the last leg, and the next match on the board', async () => {
    await seed({ corrected: [0] }, { results: [null, win, null] });
    const device = await pair(1);
    const match = await start(device, 0);

    await service.save(device, '0', afterLegs(match, 'bottom', 'top', 'bottom', 'bottom'));

    expect(stored()).toMatchObject({ version: 3, results: [{ top: 1, bottom: 3 }, win, null] });
    expect(stored().scoring).toMatchObject({ scored: [0], corrected: [], schedule: { 2: waiting(1) } });
    expect(item(1).live).toBeNull();
    expect(await service.view(device)).toMatchObject({ state: 'next', match: { matchIndex: 2, top: 'Bob', bottom: 'Cat' } });
    expect(events().filter((event) => event === 'board_match_completed')).toHaveLength(1);
  });

  it('finishes the tournament with the final, and the board has nothing more', async () => {
    await seed({ schedule: { 2: waiting(1) } }, { results: [win, win, null] });
    const device = await pair(1);

    await service.save(device, '2', afterLegs(await start(device, 2), 'top', 'top', 'top'));

    expect(stored()).toMatchObject({ status: 'complete', champion: 'Ann' });
    expect(await service.view(device)).toMatchObject({ state: 'allComplete' });
  });

  it('changes nothing when the last save arrives again', async () => {
    await seed();
    const device = await pair(1);
    const complete = afterLegs(await start(device, 0), 'top', 'top', 'top');
    await service.save(device, '0', complete);

    await service.save(device, '0', complete);

    expect(stored().version).toBe(3);
    expect(events().filter((event) => event === 'board_match_completed')).toHaveLength(1);
  });

  it('is a 409 once the organiser has abandoned the match, even if it has been started again', async () => {
    await seed();
    const device = await pair(1);
    const old = await start(device, 0);
    await organiser.moveMatch(ID, '0', 'alice', { to: 'hold', expectedVersion: 2 });
    expect(await statusOf(service.save(device, '0', afterLegs(old, 'top')))).toBe(409);

    await organiser.moveMatch(ID, '0', 'alice', { to: { board: 1 }, expectedVersion: 3 });
    const again = await start(device, 0);

    expect(await statusOf(service.save(device, '0', afterLegs(old, 'top')))).toBe(409);
    await service.save(device, '0', afterLegs(again, 'top', 'top', 'top'));
    expect(await statusOf(service.save(device, '0', afterLegs(old, 'top')))).toBe(409);
  });

  it("doesn't bring back a match that is abandoned while a leg is being saved", async () => {
    await seed();
    const device = await pair(1);
    const match = await start(device, 0);
    boards.beforeSaves.push(async () => void (await organiser.moveMatch(ID, '0', 'alice', { to: 'hold', expectedVersion: 2 })));

    expect(await statusOf(service.save(device, '0', afterLegs(match, 'top')))).toBe(409);

    expect(await boards.findMatch(ID, 0)).toBeUndefined();
    expect(item(1).live).toBeNull();
  });

  it("is a 409 for another board's match, and a 400 for a bad match number or a match nobody could play", async () => {
    await seed();
    const [one, two] = [await pair(1), await pair(2)];
    const match = await start(one, 0);

    expect(await statusOf(service.save(two, '0', afterLegs(match, 'top')))).toBe(409);
    expect(await statusOf(service.save(one, 'x', afterLegs(match, 'top')))).toBe(400);
    expect(await statusOf(service.save(one, '0', { ...afterLegs(match, 'top'), legs: [] }))).toBe(400);
  });

  it('stores both results when two boards finish at once', async () => {
    await seed();
    const [one, two] = [await pair(1), await pair(2)];
    const [first, second] = [await start(one, 0), await start(two, 1)];
    boards.beforeSaves.push(() => service.save(two, '1', afterLegs(second, 'bottom', 'bottom', 'bottom')));

    await service.save(one, '0', afterLegs(first, 'top', 'top', 'top'));

    expect(stored()).toMatchObject({ version: 5, results: [win, { top: 0, bottom: 3 }, null] });
    expect(stored().scoring).toMatchObject({ scored: [1, 0], schedule: { 2: waiting(1) } });
  });

  it('tries a leg again if the board was being written at the time', async () => {
    await seed();
    const device = await pair(1);
    const match = await start(device, 0);
    vi.spyOn(boards, 'saveMatch').mockResolvedValueOnce(false);
    pauses = [];

    await service.save(device, '0', afterLegs(match, 'top'));

    expect(item(1).live!.legs).toEqual({ top: 1, bottom: 0 });
    expect(pauses).toEqual(RETRY_PAUSES_MS.slice(0, 2));
  });

  it.each([
    ['abandoned', (t: StoredTournament) => (t.scoring!.schedule = {})],
    ['back waiting', (t: StoredTournament) => (t.scoring!.schedule = { 0: waiting(1) })],
    ['started again', (t: StoredTournament) => (t.scoring!.schedule = { 0: { board: 1, state: 'live', attempt: 9 } })],
  ])('never stores a result for a match the tournament has %s', async (_, change) => {
    await seed();
    const device = await pair(1);
    const complete = afterLegs(await start(device, 0), 'top', 'top', 'top');
    change(stored());

    await expect(service.save(device, '0', complete)).rejects.toThrow('got in first');

    expect(stored().results[0]).toBeNull();
  });

  it("gives up with an error that isn't a 409, which would tell the device to stop scoring", async () => {
    await seed();
    const device = await pair(1);
    const match = await start(device, 0);
    vi.spyOn(boards, 'saveMatch').mockResolvedValue(false);
    pauses = [];

    const error = await service.save(device, '0', afterLegs(match, 'top')).catch((thrown: unknown) => thrown);

    expect(error).not.toBeInstanceOf(HttpError);
    expect(pauses).toEqual(RETRY_PAUSES_MS);
  });
});

describe('live viewing (tournament-live-viewing)', () => {
  let publisher: RecordingPublisher;

  beforeEach(() => {
    publisher = new RecordingPublisher();
    organiser = new TournamentService(tournaments, () => 0, () => new Date(now), publisher);
    service = new BoardService(tournaments, boards, async (most) => void pauses.push(most), () => new Date(now), publisher);
  });

  const watched = (change: Partial<StoredTournament> = {}) => seed({ liveViewing: true }, change);
  const visit = (score: number, dartsAtDouble = 0) => ({ score, dartsAtDouble });
  /** Ann threw first, and each side has had a visit. */
  const leg = (change: object = {}) => ({
    attempt: 2,
    legs: { top: 0, bottom: 0 },
    seq: 1,
    starter: 'top' as const,
    visits: { top: [visit(60)], bottom: [visit(100)] },
    ...change,
  });
  const visitEvents = () => publisher.events.filter(({ event }) => event.type === 'visit');

  it('keeps the leg under way on the board, and tells its viewers (D5)', async () => {
    await watched();
    const device = await pair(1);
    await start(device, 0);

    await service.saveVisits(device, '0', leg());

    expect(item(1).live!.currentLeg).toEqual({ starter: 'top', visits: { top: [visit(60)], bottom: [visit(100)] }, seq: 1 });
    expect(visitEvents()).toEqual([
      {
        tournamentId: ID,
        matchIndex: 0,
        event: { type: 'visit', attempt: 2, legsPlayed: 0, seq: 1, currentLeg: { starter: 'top', visits: { top: [visit(60)], bottom: [visit(100)] } } },
      },
    ]);
    expect(stored().version).toBe(2);
  });

  it('takes a newer send, a correction included, and is a 409 for one that is no newer (D5)', async () => {
    await watched();
    const device = await pair(1);
    await start(device, 0);
    await service.saveVisits(device, '0', leg({ seq: 5 }));

    const corrected = leg({ seq: 6, visits: { top: [visit(45)], bottom: [visit(100)] } });
    await service.saveVisits(device, '0', corrected);
    expect(await statusOf(service.saveVisits(device, '0', leg({ seq: 6 })))).toBe(409);
    expect(await statusOf(service.saveVisits(device, '0', leg({ seq: 4 })))).toBe(409);

    expect(item(1).live!.currentLeg).toMatchObject({ seq: 6, visits: { top: [visit(45)] } });
    expect(visitEvents().map(({ event }) => event.type === 'visit' && event.seq)).toEqual([5, 6]);
  });

  it("is a 409 for a leg the board has finished, and the next leg starts with none kept (D17)", async () => {
    await watched();
    const device = await pair(1);
    const match = await start(device, 0);
    await service.saveVisits(device, '0', leg({ seq: 9 }));

    await service.save(device, '0', afterLegs(match, 'bottom'));
    expect(item(1).live).toEqual({ matchIndex: 0, attempt: 2, legs: { top: 0, bottom: 1 } });
    expect(await statusOf(service.saveVisits(device, '0', leg({ seq: 10 })))).toBe(409);

    await service.saveVisits(device, '0', leg({ seq: 1, legs: { top: 0, bottom: 1 }, starter: 'bottom', visits: { top: [], bottom: [visit(26)] } }));
    expect(item(1).live!.currentLeg).toMatchObject({ seq: 1, starter: 'bottom' });
    expect(visitEvents().at(-1)!.event).toMatchObject({ legsPlayed: 1, seq: 1 });
  });

  it('is a 409 for another attempt, or once the organiser has abandoned the match, who tells its viewers (D10)', async () => {
    await watched();
    const device = await pair(1);
    await start(device, 0);
    expect(await statusOf(service.saveVisits(device, '0', leg({ attempt: 3 })))).toBe(409);

    await organiser.moveMatch(ID, '0', 'alice', { to: 'hold', expectedVersion: 2 });

    expect(await statusOf(service.saveVisits(device, '0', leg()))).toBe(409);
    expect(publisher.events.at(-1)).toEqual({ tournamentId: ID, matchIndex: 0, event: { type: 'stopped', attempt: 2 } });
    expect(visitEvents()).toEqual([]);
  });

  it("is a 409 for a match that isn't on the device's board, a 400 for a match that doesn't exist or a leg no darts make", async () => {
    await watched();
    const [one, two] = [await pair(1), await pair(2)];
    await start(one, 0);
    await start(two, 1);

    expect(await statusOf(service.saveVisits(two, '0', leg({ attempt: 3 })))).toBe(409);
    expect(await statusOf(service.saveVisits(one, '3', leg()))).toBe(400);
    expect(await statusOf(service.saveVisits(one, '0', leg({ visits: { top: [visit(179)], bottom: [] } })))).toBe(400);
    expect(await statusOf(service.saveVisits('Board nonsense', '0', leg()))).toBe(401);
    expect(item(1).live).not.toHaveProperty('currentLeg');
  });

  it("is a 404 for a tournament without live viewing, whose viewers are told nothing (R9)", async () => {
    await seed();
    const device = await pair(1);
    const match = await start(device, 0);

    expect(await statusOf(service.saveVisits(device, '0', leg()))).toBe(404);
    await service.save(device, '0', afterLegs(match, 'top', 'top'));
    expect(publisher.events).toEqual([]);
  });

  it('tells viewers as the match starts, at the end of each leg and as it is won, and once only (D10)', async () => {
    await watched();
    const device = await pair(1);
    const match = await start(device, 0);
    await start(device, 0);
    const one = afterLegs(match, 'top');
    await service.save(device, '0', one);
    const two = afterLegs(one, 'top');
    await service.save(device, '0', two);
    const won = afterLegs(two, 'top');
    await service.save(device, '0', won);
    await service.save(device, '0', won);

    // The match as the server stored it: what a viewer is shown is what the bracket's stats will say.
    const kept = async () => (await boards.findMatch(ID, 0))!.match;
    expect(publisher.events.at(-1)!.event).toMatchObject({ matchState: await kept() });
    expect(
      publisher.events.map(({ matchIndex, event }) => ({
        matchIndex,
        ...event,
        ...('matchState' in event && { matchState: [event.matchState.matchStatus, event.matchState.legs.length] }),
      })),
    ).toEqual([
      { matchIndex: 0, type: 'started', attempt: 2, legsPlayed: 0, seq: 0, matchState: ['IN_PROGRESS', 0] },
      { matchIndex: 0, type: 'leg', attempt: 2, legsPlayed: 1, seq: 0, matchState: ['IN_PROGRESS', 1] },
      { matchIndex: 0, type: 'leg', attempt: 2, legsPlayed: 2, seq: 0, matchState: ['IN_PROGRESS', 2] },
      { matchIndex: 0, type: 'complete', attempt: 2, legsPlayed: 3, seq: 0, matchState: ['COMPLETED', 3] },
    ]);
    expect([match, one, two, won].map(({ legs }) => legs.length)).toEqual([0, 1, 2, 3]);
  });

  it("tells viewers only what was stored: not a start or a leg that lost to another change", async () => {
    await watched();
    const device = await pair(1);
    boards.beforeSaves.push(async () => void (await organiser.setBoardCount(ID, 'alice', { boardCount: 3, expectedVersion: 1 })));
    const match = await start(device, 0);
    boards.beforeSaves.push(() => {
      item(1).live!.attempt = 9;
    });
    boards.beforeSaves.push(() => {
      item(1).live!.attempt = 3;
    });
    await service.save(device, '0', afterLegs(match, 'top'));

    expect(publisher.types()).toEqual(['started', 'leg']);
    expect(publisher.events[0]!.event).toMatchObject({ attempt: 3 });
  });

  it("still keeps the leg when its viewers can't be told, and says so in the log (D9)", async () => {
    await watched();
    const device = await pair(1);
    await start(device, 0);
    const warn = vi.spyOn(logger, 'warn');
    publisher.fails = true;

    await service.saveVisits(device, '0', leg());

    expect(item(1).live!.currentLeg).toMatchObject({ seq: 1 });
    expect(warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ event: 'live_publish_failed', tournamentId: ID, type: 'visit' }));
  });

  describe('carrying on mid-leg (D18)', () => {
    const kept = { starter: 'top', visits: { top: [visit(60)], bottom: [visit(100)] }, seq: 7 };

    it("gives a device the leg under way, as the board last sent it, to carry on from", async () => {
      await watched();
      const device = await pair(1);
      await start(device, 0);
      expect(await service.view(device)).not.toHaveProperty('currentLeg');

      await service.saveVisits(device, '0', leg({ seq: 7 }));

      expect(await service.view(device)).toMatchObject({ state: 'live', currentLeg: kept });
      // A device that starts the match again is told the same.
      expect(await service.start(device, '0', { firstThrower: 'bottom' })).toMatchObject({ state: 'live', currentLeg: kept });
      // And another device paired to the board in its place.
      expect(await service.view(await pair(1))).toMatchObject({ state: 'live', currentLeg: kept });
    });

    it("gives none from a leg the match has finished: the next leg starts afresh", async () => {
      await watched();
      const device = await pair(1);
      const match = await start(device, 0);
      await service.saveVisits(device, '0', leg({ seq: 7 }));

      await service.save(device, '0', afterLegs(match, 'bottom'));

      expect(await service.view(device)).toMatchObject({ state: 'live', matchState: { challengedUserMatchState: { legsWon: 1 } } });
      expect(await service.view(device)).not.toHaveProperty('currentLeg');
    });

    it("gives none if the board's leg isn't from the point the match is at: they're stored apart", async () => {
      await watched();
      const device = await pair(1);
      await start(device, 0);
      await service.saveVisits(device, '0', leg({ seq: 7 }));

      // The leg-end save's two writes, with only the board's item written so far.
      item(1).live!.legs = { top: 1, bottom: 0 };

      expect(await service.view(device)).not.toHaveProperty('currentLeg');
    });

    it('gives none without live viewing, whatever the board has kept', async () => {
      await seed();
      const device = await pair(1);
      await start(device, 0);
      item(1).live!.currentLeg = { starter: 'top', visits: { top: [visit(60)], bottom: [] }, seq: 7 };

      expect(await service.view(device)).toMatchObject({ state: 'live', liveViewing: false });
      expect(await service.view(device)).not.toHaveProperty('currentLeg');
    });
  });
});

describe('RETRY_PAUSES_MS', () => {
  it('gives each of 8 boards finishing at once a turn, well within the 10 seconds a request has', () => {
    expect(RETRY_PAUSES_MS).toHaveLength(8);
    expect(RETRY_PAUSES_MS.reduce((total, most) => total + most)).toBeLessThan(2000);
  });
});
