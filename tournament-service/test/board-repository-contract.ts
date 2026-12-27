import { beforeEach, describe, expect, it } from 'vitest';
import { type BoardMatch, applySave, matchInfo, startMatch } from '../src/board-match';
import type { BoardRepository } from '../src/board-service';
import type { TournamentRepository } from '../src/tournament';
import type { StoredTournament } from '../src/tournament-bracket';
import { scoringOf, storedTournament } from './fakes';
import { afterLegs } from './played-match';

/**
 * The behaviour BoardService relies on from a BoardRepository, with the TournamentRepository over the same tables. Run
 * against the in-memory fakes (unit, fakes.test.ts) and the DynamoDB repositories (integration), so they behave alike.
 */
export function boardRepositoryContract(
  name: string,
  setUp: () => Promise<{
    tournaments: TournamentRepository;
    boards: BoardRepository;
    addTournament: (tournament: StoredTournament) => Promise<void>;
  }>,
): void {
  describe(`BoardRepository contract: ${name}`, () => {
    let tournaments: TournamentRepository;
    let boards: BoardRepository;
    const tournament = storedTournament({ scoring: scoringOf() });
    const ID = tournament.tournamentId;
    const at = (minute: number) => `2026-12-18T19:${String(minute).padStart(2, '0')}:00.000Z`;

    beforeEach(async () => {
      const made = await setUp();
      ({ tournaments, boards } = made);
      await made.addTournament(tournament);
    });

    async function pair(board: number, tokenHash: string, minute = 0): Promise<void> {
      await boards.offerPairing(ID, board, 'code', at(minute + 2));
      expect(await boards.redeemPairing(ID, board, 'code', tokenHash, at(minute))).toBe(true);
    }
    const started = (attempt = 2, board = 1): BoardMatch =>
      startMatch({ tournamentId: ID, info: matchInfo(tournament, 0), board, attempt, firstThrower: 'top', startedAt: at(1) });
    const save = (match: BoardMatch, change: object = {}) =>
      boards.saveMatch({ tournamentId: ID, tokenHash: 'token', now: at(5), match, isStart: false, ...change });
    const statuses = () => tournaments.boards(ID);

    it('pairs a device with a code once, before it expires', async () => {
      await boards.offerPairing(ID, 1, 'code', at(2));

      expect(await boards.redeemPairing(ID, 1, 'wrong', 'token', at(1))).toBe(false);
      expect(await boards.redeemPairing(ID, 2, 'code', 'token', at(1))).toBe(false);
      expect(await boards.redeemPairing(ID, 1, 'code', 'token', at(2))).toBe(false);
      expect(await boards.redeemPairing(ID, 1, 'code', 'token', at(1))).toBe(true);
      expect(await boards.redeemPairing(ID, 1, 'code', 'another', at(1))).toBe(false);

      expect(await boards.findBoard(ID, 1)).toEqual({ tokenHash: 'token', lastSeenAt: at(1), live: null });
      expect(await boards.findBoard(ID, 2)).toBeUndefined();
      expect(await statuses()).toEqual([{ board: 1, paired: true, pairedAt: at(1), lastSeenAt: at(1), live: null }]);
    });

    it('keeps the device until a new code is used, and only the latest code', async () => {
      await pair(1, 'token');

      await boards.offerPairing(ID, 1, 'first', at(5));
      await boards.offerPairing(ID, 1, 'second', at(5));
      expect((await boards.findBoard(ID, 1))!.tokenHash).toBe('token');
      expect(await boards.redeemPairing(ID, 1, 'first', 'new', at(4))).toBe(false);
      expect(await boards.redeemPairing(ID, 1, 'second', 'new', at(4))).toBe(true);
      expect((await boards.findBoard(ID, 1))!.tokenHash).toBe('new');
    });

    it('forgets a device and any code when a board is unpaired, and adds nothing for one never paired', async () => {
      await pair(1, 'token');
      await boards.offerPairing(ID, 1, 'code', at(5));

      await boards.unpair(ID, 1);
      await boards.unpair(ID, 2);

      expect((await boards.findBoard(ID, 1))!.tokenHash).toBeUndefined();
      expect(await boards.redeemPairing(ID, 1, 'code', 'token', at(4))).toBe(false);
      expect(await statuses()).toEqual([{ board: 1, paired: false, pairedAt: null, lastSeenAt: null, live: null }]);
    });

    it('notes when a device was seen, but not one that has been replaced', async () => {
      await pair(1, 'token');

      await boards.seen(ID, 1, 'token', at(3));
      await boards.seen(ID, 1, 'old', at(4));
      await boards.seen(ID, 2, 'token', at(4));

      expect((await statuses()).map(({ board, lastSeenAt }) => [board, lastSeenAt])).toEqual([[1, at(3)]]);
    });

    it('starts a match with its tournament and its board, and reads it back whole', async () => {
      await pair(1, 'token');
      const match = started();

      expect(await save(match, { isStart: true, tournament: { ...tournament, version: 2 } })).toBe(true);

      expect(await boards.findMatch(ID, 0)).toEqual(match);
      expect(await boards.findMatch(ID, 1)).toBeUndefined();
      expect((await tournaments.find(ID))!.version).toBe(2);
      expect((await statuses())[0]).toMatchObject({ lastSeenAt: at(5), live: { matchIndex: 0, attempt: 2, legs: { top: 0, bottom: 0 } } });
    });

    it("stores nothing if the tournament changed, or the device isn't the board's any more", async () => {
      await pair(1, 'token');
      const version = (n: number) => ({ isStart: true, tournament: { ...tournament, version: n } });

      expect(await save(started(), version(3))).toBe(false);
      expect(await save(started(), { ...version(2), tokenHash: 'old' })).toBe(false);
      expect(await save(started(2, 2), version(2))).toBe(false);

      expect(await boards.findMatch(ID, 0)).toBeUndefined();
      expect((await tournaments.find(ID))!.version).toBe(1);
      expect((await statuses()).map(({ live }) => live)).toEqual([null]);
    });

    it('saves each leg, resent or not, but never with fewer legs or for another attempt', async () => {
      await pair(1, 'token');
      await save(started(), { isStart: true });
      const one = applySave(started(), afterLegs(started().match, 'top'), at(2));
      const two = applySave(started(), afterLegs(started().match, 'top', 'bottom'), at(3));

      expect(await save(one)).toBe(true);
      expect(await save(one)).toBe(true);
      expect(await save(two)).toBe(true);
      expect(await save(one)).toBe(false);
      expect(await save({ ...two, attempt: 3 })).toBe(false);
      expect(await save(two, { tokenHash: 'old' })).toBe(false);

      expect(await boards.findMatch(ID, 0)).toEqual(two);
      expect((await statuses())[0]!.live).toEqual({ matchIndex: 0, attempt: 2, legs: { top: 1, bottom: 1 } });
    });

    it('completes a match once, with its result in the tournament, and leaves the board free', async () => {
      await pair(1, 'token');
      await save(started(), { isStart: true });
      const complete = applySave(started(), afterLegs(started().match, 'top', 'top', 'top'), at(9));
      const results = [{ top: 3, bottom: 0 }, null, null];

      expect(await save(complete, { tournament: { ...tournament, results, version: 2 } })).toBe(true);
      expect(await save(complete, { tournament: { ...tournament, version: 3 } })).toBe(false);

      expect(await boards.findMatch(ID, 0)).toEqual(complete);
      expect(await tournaments.find(ID)).toMatchObject({ results, version: 2 });
      expect((await statuses())[0]!.live).toBeNull();
    });

    it('has nothing left to save to once the organiser abandons the match', async () => {
      await pair(1, 'token');
      await save(started(), { isStart: true });

      expect(await tournaments.replace({ ...tournament, version: 2 }, 1, { matchIndex: 0, board: 1 })).toBe(true);

      expect(await save(applySave(started(), afterLegs(started().match, 'top'), at(2)))).toBe(false);
      expect(await boards.findMatch(ID, 0)).toBeUndefined();
      expect((await statuses())[0]).toMatchObject({ paired: true, live: null });
    });

    describe('the leg under way (tournament-live-viewing, D5, D17)', () => {
      const leg = (seq: number, top = [60]) => ({
        starter: 'top' as const,
        visits: { top: top.map((score) => ({ score, dartsAtDouble: 0 })), bottom: [] },
        seq,
      });
      const visits = (currentLeg: ReturnType<typeof leg>, change: object = {}) =>
        boards.saveVisits({ tournamentId: ID, board: 1, tokenHash: 'token', matchIndex: 0, attempt: 2, legs: { top: 0, bottom: 0 }, currentLeg, ...change });
      const live = async () => (await statuses())[0]!.live;

      beforeEach(async () => {
        await pair(1, 'token');
        await save(started(), { isStart: true });
      });

      it('is kept on the board, and only a newer one replaces it', async () => {
        expect(await visits(leg(2))).toBe(true);
        expect(await live()).toEqual({ matchIndex: 0, attempt: 2, legs: { top: 0, bottom: 0 }, currentLeg: leg(2) });
        // Read with the token, for the device to carry on from (D18).
        expect((await boards.findBoard(ID, 1))!.live).toEqual(await live());

        expect(await visits(leg(2, [100]))).toBe(false);
        expect(await visits(leg(1, [100]))).toBe(false);
        expect(await visits(leg(3, [100]))).toBe(true);
        expect((await live())!.currentLeg).toEqual(leg(3, [100]));
      });

      it("is only for the match, attempt and legs the board has live, and the device that's paired", async () => {
        for (const change of [
          { matchIndex: 1 },
          { attempt: 3 },
          { legs: { top: 1, bottom: 0 } },
          { legs: { top: 0, bottom: 1 } },
          { tokenHash: 'another' },
          { board: 2 },
        ]) {
          expect(await visits(leg(1), change), JSON.stringify(change)).toBe(false);
        }
        expect(await live()).not.toHaveProperty('currentLeg');
      });

      it('goes with the end of the leg, and with an abandon', async () => {
        await visits(leg(5));
        expect(await save(applySave(started(), afterLegs(started().match, 'top'), at(2)))).toBe(true);
        expect(await live()).toEqual({ matchIndex: 0, attempt: 2, legs: { top: 1, bottom: 0 } });
        expect(await visits(leg(6))).toBe(false);
        expect(await visits(leg(1), { legs: { top: 1, bottom: 0 } })).toBe(true);

        expect(await tournaments.replace({ ...tournament, version: 2 }, 1, { matchIndex: 0, board: 1 })).toBe(true);
        expect(await live()).toBeNull();
        expect(await visits(leg(2), { legs: { top: 1, bottom: 0 } })).toBe(false);
      });
    });

    it('cuts every device off when the tournament is deleted', async () => {
      await pair(1, 'token');
      await save(started(), { isStart: true });

      await tournaments.deleteScores(ID);

      expect(await boards.findBoard(ID, 1)).toBeUndefined();
      expect(await boards.findMatch(ID, 0)).toBeUndefined();
      expect(await save(started(), { isStart: true })).toBe(false);
      await boards.seen(ID, 1, 'token', at(9));
      expect(await statuses()).toEqual([]);
    });
  });
}
