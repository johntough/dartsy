import type { HttpError } from '@dartsy/shared/http';
import { beforeEach, describe, expect, it } from 'vitest';
import { type BoardMatch, applySave, matchInfo, startMatch } from '../src/board-match';
import type { Side, StoredTournament } from '../src/tournament-bracket';
import { TournamentStatsService } from '../src/tournament-stats';
import { FakeTournamentRepository, scoringOf, storedTournament, tournamentId } from './fakes';
import { afterLegs } from './played-match';

const ID = tournamentId(1);
const now = '2026-12-18T19:30:00.000Z';
const win = { top: 3, bottom: 0 };

let tournaments: FakeTournamentRepository;
let matches: Map<number, BoardMatch>;
let reads: number[];
let service: TournamentStatsService;

beforeEach(() => {
  tournaments = new FakeTournamentRepository();
  matches = new Map();
  reads = [];
  service = new TournamentStatsService(tournaments, {
    findMatch: async (_, index) => {
      reads.push(index);
      return matches.get(index);
    },
  });
});

async function seed(change: Partial<StoredTournament>): Promise<StoredTournament> {
  const tournament = storedTournament(change);
  await tournaments.create(tournament);
  return tournament;
}
function play(tournament: StoredTournament, index: number, ...winners: Side[]): void {
  const start = startMatch({ tournamentId: ID, info: matchInfo(tournament, index), board: 1, attempt: 2, firstThrower: 'top', startedAt: now });
  matches.set(index, applySave(start, afterLegs(start.match, ...winners), now));
}
const statusOf = (request: Promise<unknown>) => request.then(() => undefined, (error: HttpError) => error.statusCode);

describe('match', () => {
  it("gives a board-scored match's stats, under the players' names now", async () => {
    const tournament = await seed({ results: [win, null, null], scoring: scoringOf({ scored: [0] }) });
    play(tournament, 0, 'top', 'top', 'top');
    tournaments.tournaments.get(ID)!.lines[0] = 'Anne';

    expect(await service.match(ID, '0')).toMatchObject({ won: true, player: { name: 'Anne', legsWon: 3 }, opponent: { name: 'Bob' } });
  });

  it("is a 404 for a match no board's result stands for, without a read, and a 400 for no such match", async () => {
    const tournament = await seed({ results: [win, win, null], scoring: scoringOf({ schedule: { 2: { board: 1, state: 'live', attempt: 2 } } }) });
    play(tournament, 2, 'top');
    await tournaments.create(storedTournament({ tournamentId: tournamentId(2), results: [win, null, null] }));

    expect(await statusOf(service.match(ID, '0'))).toBe(404);
    expect(await statusOf(service.match(ID, '2'))).toBe(404);
    expect(await statusOf(service.match(tournamentId(2), '0'))).toBe(404);
    expect(await statusOf(service.match(tournamentId(3), '0'))).toBe(404);
    expect(await statusOf(service.match(ID, '3'))).toBe(400);
    expect(reads).toEqual([]);
  });

  it('is a 404 if the result was corrected after the tournament was read, even if the match has started again', async () => {
    const tournament = await seed({ results: [win, null, null], scoring: scoringOf({ scored: [0] }) });

    expect(await statusOf(service.match(ID, '0'))).toBe(404);
    play(tournament, 0, 'top');
    expect(await statusOf(service.match(ID, '0'))).toBe(404);
  });
});

describe('champion', () => {
  const complete = { results: [win, win, win], status: 'complete' as const, champion: 'Ann' };

  it("reads only the winner's matches that have stats", async () => {
    const tournament = await seed({ ...complete, scoring: scoringOf({ scored: [0, 1] }) });
    play(tournament, 0, 'top', 'top', 'top');
    play(tournament, 1, 'top', 'top', 'top');

    const champion = await service.champion(ID);

    expect(reads).toEqual([0]);
    expect(champion).toMatchObject({ name: 'Ann', legsWon: 6, stats: { matchesCounted: 1 }, run: [{ hasStats: true }, { hasStats: false }] });
  });

  it('leaves out a match whose stats went after the tournament was read', async () => {
    const tournament = await seed({ ...complete, scoring: scoringOf({ scored: [0, 2] }) });
    play(tournament, 2, 'top');

    expect((await service.champion(ID)).stats).toBeNull();
  });

  it('has the run of a draw-only tournament', async () => {
    await seed(complete);

    expect(await service.champion(ID)).toMatchObject({ name: 'Ann', stats: null, run: [{ opponent: 'Bob' }, { opponent: 'Cat' }] });
  });

  it('is a 404 until there is a winner', async () => {
    await seed({ scoring: scoringOf() });

    expect(await statusOf(service.champion(ID))).toBe(404);
    expect(await statusOf(service.champion(tournamentId(2)))).toBe(404);
  });
});
