import { beforeEach, describe, expect, it } from 'vitest';
import type { StoredCode } from '@dartsy/shared/creation-codes';
import { type TournamentRepository, startOrder } from '../src/tournament';
import type { StoredTournament } from '../src/tournament-bracket';
import { groupTournament, scoringOf, storedCode, storedTournament, tournamentId, undrawnTournament } from './fakes';

/**
 * The behaviour TournamentService relies on from a TournamentRepository. Run against the in-memory fake (unit,
 * fakes.test.ts) and DynamoDbTournamentRepository (integration), so they behave alike.
 */
export function tournamentRepositoryContract(
  name: string,
  setUp: () => Promise<{ repository: TournamentRepository; addCode: (codeHash: string, code: StoredCode) => Promise<unknown> }>,
): void {
  describe(`TournamentRepository contract: ${name}`, () => {
    let repository: TournamentRepository;
    let addCode: (codeHash: string, code: StoredCode) => Promise<unknown>;

    beforeEach(async () => {
      ({ repository, addCode } = await setUp());
    });

    /** Tournament n, created and starting on day n of December (so a higher n starts later). */
    const tournament = (n: number, change: Partial<StoredTournament> = {}) =>
      storedTournament({
        tournamentId: tournamentId(n),
        ...at(n),
        ...change,
      });
    const at = (n: number) => ({
      createdAt: `2026-12-${String(n).padStart(2, '0')}T12:00:00.000Z`,
      startsAt: `2026-12-${String(n).padStart(2, '0')}T19:00:00.000Z`,
    });
    const place = (n: number) => startOrder(tournament(n));
    const ids = (entries: { tournamentId: string }[]) => entries.map((entry) => entry.tournamentId);

    async function createAll(...tournaments: StoredTournament[]): Promise<void> {
      for (const t of tournaments) expect(await create(t)).toBe('created');
    }
    /** With a new code. */
    async function create(t: StoredTournament) {
      const codeHash = crypto.randomUUID();
      await addCode(codeHash, storedCode());
      return repository.create(t, codeHash);
    }

    it('stores a new tournament and reads it back whole', async () => {
      const t = tournament(1, { results: [{ top: 3, bottom: 1 }, { walkover: 'bottom' }, null], champion: undefined });

      await createAll(t);

      expect(await repository.find(t.tournamentId)).toEqual(t);
    });

    it('stores one with groups, before its draw and after', async () => {
      const undrawn = groupTournament({ ...tournament(1), lines: [], players: ['Ann'], results: [], status: 'upcoming' }, { groups: [] });
      await createAll(undrawn);
      expect(await repository.find(undrawn.tournamentId)).toEqual(undrawn);

      const recorded = {
        removed: [7],
        bulls: [[2, 0, 1]],
        markers: { 3: 0, 4: 'volunteer' as const },
        finished: [3],
        totals: { 3: { top: [501, 20] as [number, number], bottom: [400, 21] as [number, number] } },
      };
      const drawn = groupTournament({ tournamentId: undrawn.tournamentId, version: 2 }, recorded);
      expect(await repository.replace(drawn, 1)).toBe(true);
      expect(await repository.find(undrawn.tournamentId)).toEqual(drawn);
    });

    it('uses up its code, once, and says a taken ID before a used code', async () => {
      await addCode('one', storedCode());
      expect(await repository.findCode('one')).toMatchObject({ kind: 'tournament', note: 'The Crown' });

      expect(await repository.create(tournament(1), 'one')).toBe('created');
      expect(await repository.findCode('one')).toMatchObject({ usedAt: at(1).createdAt, usedFor: tournamentId(1) });
      expect(await repository.create(tournament(1), 'one')).toBe('idTaken');
      expect(await repository.create(tournament(2), 'one')).toBe('codeRefused');

      expect(await repository.find(tournamentId(2))).toBeUndefined();
      expect((await repository.findVenue('the-crown'))?.tournamentCount).toBe(1);
    });

    it('stores nothing with a code that has expired, was cancelled or was never made', async () => {
      await addCode('expired', storedCode({ validUntil: at(1).createdAt }));
      await addCode('cancelled', storedCode({ cancelledAt: '2026-01-02T00:00:00.000Z' }));

      for (const codeHash of ['expired', 'cancelled', 'unknown']) {
        expect(await repository.create(tournament(1), codeHash), codeHash).toBe('codeRefused');
      }
      expect(await repository.findCode('unknown')).toBeUndefined();
      expect(await repository.find(tournamentId(1))).toBeUndefined();
      expect(await repository.findVenue('the-crown')).toBeUndefined();
    });

    it('stores a tournament before its draw, then with it, the players gone', async () => {
      const t = undrawnTournament({ tournamentId: tournamentId(1), players: ['Dan', 'Ann', 'Cat', 'Bob'] });
      await createAll(t);
      expect(await repository.find(t.tournamentId)).toEqual(t);

      const { players: _, ...rest } = t;
      const drawn: StoredTournament = { ...rest, lines: ['Ann', 'Bob', 'Cat', 'Dan'], results: [null, null, null], status: 'inProgress', version: 2 };
      expect(await repository.replace(drawn, 1)).toBe(true);
      expect(await repository.find(t.tournamentId)).toEqual(drawn);
    });

    it('stores scoring whole: a waiting and a live match, and those held, scored and corrected', async () => {
      const scoring = scoringOf({
        schedule: { 0: { board: 2, state: 'waiting' }, 1: { board: 1, state: 'live', attempt: 7 } },
        held: [3],
        scored: [4],
        corrected: [5, 6],
      });
      const t = tournament(1, { scoring });
      await createAll(t);

      expect(await repository.find(t.tournamentId)).toEqual(t);
    });

    it('has no boards for a tournament until one is paired, and nothing to delete', async () => {
      await createAll(tournament(1, { scoring: scoringOf() }));

      expect(await repository.boards(tournamentId(1))).toEqual([]);
      await repository.deleteScores(tournamentId(1));
    });

    it('finds nothing for an unknown tournament', async () => {
      expect(await repository.find(tournamentId(99))).toBeUndefined();
    });

    it('refuses a second tournament with the same ID, and counts it at its venue once', async () => {
      await createAll(tournament(1));

      expect(await create(tournament(1, { name: 'Other' }))).toBe('idTaken');

      expect((await repository.find(tournamentId(1)))?.name).toBe('Friday Knockout');
      expect((await repository.findVenue('the-crown'))?.tournamentCount).toBe(1);
    });

    it('adds a new venue with its first tournament, and keeps its first spelling as more are added', async () => {
      await createAll(tournament(1, { venueName: 'The Crown' }), tournament(2, { venueName: 'the crown' }));

      expect(await repository.findVenue('the-crown')).toEqual({
        venueKey: 'the-crown',
        displayName: 'The Crown',
        tournamentCount: 2,
        lastTournamentAt: '2026-12-02T12:00:00.000Z',
      });
      expect(await repository.findVenue('the-plough')).toBeUndefined();
    });

    it('lists every venue in key order', async () => {
      await createAll(
        tournament(1, { venueKey: 'the-plough', venueName: 'The Plough' }),
        tournament(2, { venueKey: 'arrows-club', venueName: 'Arrows Club' }),
        tournament(3),
      );

      expect((await repository.venues()).map((venue) => venue.displayName)).toEqual(['Arrows Club', 'The Crown', 'The Plough']);
    });

    it('lists no venues before the first tournament', async () => {
      expect(await repository.venues()).toEqual([]);
    });

    it('replaces a tournament only from the version stored', async () => {
      await createAll(tournament(1));
      const changed = tournament(1, { results: [{ top: 3, bottom: 0 }, null, null], version: 2 });

      expect(await repository.replace(changed, 2)).toBe(false);
      expect(await repository.replace(changed, 1)).toBe(true);
      expect(await repository.find(tournamentId(1))).toEqual(changed);
      expect(await repository.replace({ ...changed, version: 3 }, 1)).toBe(false);
    });

    it("doesn't replace a tournament that doesn't exist", async () => {
      expect(await repository.replace(tournament(1), 1)).toBe(false);
      expect(await repository.find(tournamentId(1))).toBeUndefined();
    });

    it("deletes a tournament and takes it off its venue's count, once", async () => {
      await createAll(tournament(1), tournament(2));

      await repository.delete(tournament(1));
      await repository.delete(tournament(1));

      expect(await repository.find(tournamentId(1))).toBeUndefined();
      expect((await repository.findVenue('the-crown'))?.tournamentCount).toBe(1);
      expect(ids(await repository.listByStatus('inProgress', { order: 'latestFirst', limit: 10 }))).toEqual([tournamentId(2)]);
    });

    it('lists a status by start, either way, at most the limit, carrying on from a place', async () => {
      await createAll(tournament(2), tournament(5), tournament(1), tournament(4), tournament(3));
      const latest = (limit: number, from?: string) => repository.listByStatus('inProgress', { order: 'latestFirst', from, limit });
      const soonest = (limit: number, from?: string) => repository.listByStatus('inProgress', { order: 'soonestFirst', from, limit });

      expect(ids(await latest(10))).toEqual([5, 4, 3, 2, 1].map(tournamentId));
      expect(ids(await latest(2))).toEqual([5, 4].map(tournamentId));
      expect(ids(await latest(2, place(4)))).toEqual([3, 2].map(tournamentId));
      expect(ids(await latest(2, place(2)))).toEqual([tournamentId(1)]);
      expect(ids(await soonest(10))).toEqual([1, 2, 3, 4, 5].map(tournamentId));
      expect(ids(await soonest(2, place(2)))).toEqual([3, 4].map(tournamentId));
      // A place no tournament has, as one deleted since, or drawn since, would leave.
      expect(ids(await soonest(10, `${tournament(3).startsAt}$`))).toEqual([4, 5].map(tournamentId));
    });

    it('orders tournaments that start at the same moment by ID, so paging misses and repeats none', async () => {
      const { startsAt } = tournament(1);
      await createAll(...[3, 1, 4, 2].map((n) => tournament(n, { startsAt })));
      const next = async (order: 'soonestFirst' | 'latestFirst', from?: string) =>
        ids(await repository.listByStatus('inProgress', { order, from, limit: 2 }));

      expect(await next('soonestFirst')).toEqual([1, 2].map(tournamentId));
      expect(await next('soonestFirst', startOrder({ startsAt, tournamentId: tournamentId(2) }))).toEqual([3, 4].map(tournamentId));
      expect(await next('latestFirst')).toEqual([4, 3].map(tournamentId));
      expect(await next('latestFirst', startOrder({ startsAt, tournamentId: tournamentId(3) }))).toEqual([2, 1].map(tournamentId));
    });

    it('moves a tournament to another list when its status changes, and within one when its start does', async () => {
      const undrawn = (n: number) => undrawnTournament({ tournamentId: tournamentId(n), ...at(n) });
      await createAll(undrawn(1), undrawn(2));
      const list = async (status: 'upcoming' | 'inProgress') => ids(await repository.listByStatus(status, { order: 'soonestFirst', limit: 10 }));

      await repository.replace({ ...undrawn(1), startsAt: at(3).startsAt, version: 2 }, 1);
      expect(await list('upcoming')).toEqual([2, 1].map(tournamentId));

      await repository.replace(tournament(2, { version: 2 }), 1);
      expect(await list('upcoming')).toEqual([tournamentId(1)]);
      expect(await list('inProgress')).toEqual([tournamentId(2)]);
    });

    it('lists each tournament as a summary, with its champion once it has one', async () => {
      await createAll(tournament(1), tournament(2, { status: 'complete', champion: 'Cat' }));
      const finished = {
        tournamentId: tournamentId(2),
        name: 'Friday Knockout',
        venueKey: 'the-crown',
        venueName: 'The Crown',
        creatorName: 'Alice',
        startsAt: '2026-12-02T19:00:00.000Z',
        playerCount: 4,
        status: 'complete',
        champion: 'Cat',
      };

      expect(await repository.listByStatus('complete', { order: 'latestFirst', limit: 10 })).toEqual([finished]);
      expect(await repository.listByVenue('the-crown', { order: 'latestFirst', limit: 10 })).toEqual([
        finished,
        { ...finished, ...{ tournamentId: tournamentId(1), startsAt: at(1).startsAt, status: 'inProgress', champion: null } },
      ]);
    });

    it("finds the tournaments someone created, and only theirs", async () => {
      await createAll(tournament(1), tournament(2, { creatorSubject: 'bob' }), tournament(3));

      expect((await repository.findIdsByCreator('alice')).toSorted()).toEqual([1, 3].map(tournamentId));
      expect(await repository.findIdsByCreator('carol')).toEqual([]);
    });

    it('notes and forgets who helps to run a tournament with its own change, or does neither', async () => {
      const ben = { adminId: 'a1', subject: 'ben', name: 'Ben' };
      const invitation = { invitationId: 'i1', codeHash: 'h', createdAt: at(1).createdAt, expiresAt: at(8).createdAt };
      await createAll(tournament(1), tournament(2));
      const helped = (n: number) => tournament(n, { version: 2, administrators: [ben], invitations: [invitation] });

      expect(await repository.addAdministrator(helped(1), 9, 'ben')).toBe(false);
      expect(await repository.findIdsByAdministrator('ben')).toEqual([]);
      expect(await repository.addAdministrator(helped(1), 1, 'ben')).toBe(true);
      expect(await repository.addAdministrator(helped(2), 1, 'ben')).toBe(true);
      expect(await repository.find(tournamentId(1))).toEqual(helped(1));
      expect((await repository.findIdsByAdministrator('ben')).toSorted()).toEqual([1, 2].map(tournamentId));
      expect(await repository.findIdsByAdministrator('be')).toEqual([]);

      const left = tournament(1, { version: 3, administrators: [] });
      expect(await repository.removeAdministrator(left, 1, 'ben')).toBe(false);
      expect(await repository.findIdsByAdministrator('ben')).toHaveLength(2);
      expect(await repository.removeAdministrator(left, 2, 'ben')).toBe(true);
      expect(await repository.find(tournamentId(1))).toEqual(left);
      expect(await repository.findIdsByAdministrator('ben')).toEqual([tournamentId(2)]);
    });

    it('forgets who helped to run a tournament when it is deleted, or one at a time', async () => {
      const [ben, caz] = ['ben', 'caz'].map((subject) => ({ adminId: `a-${subject}`, subject, name: subject }));
      await createAll(tournament(1));
      await repository.addAdministrator(tournament(1, { version: 2, administrators: [ben!] }), 1, 'ben');
      const both = tournament(1, { version: 3, administrators: [ben!, caz!] });
      await repository.addAdministrator(both, 2, 'caz');

      await repository.forgetAdministration(tournamentId(1), 'ben');
      expect(await repository.findIdsByAdministrator('ben')).toEqual([]);
      expect(await repository.findIdsByAdministrator('caz')).toEqual([tournamentId(1)]);
      await repository.delete(both);
      expect(await repository.findIdsByAdministrator('caz')).toEqual([]);
    });

    it('notes and forgets who registered with its own change, or does neither, and one at a time (tournament-registration, D35)', async () => {
      await createAll(tournament(1), tournament(2));
      const changed = (n: number, version: number) => tournament(n, { version, name: `V${version}` });

      expect(await repository.addRegistration(changed(1, 2), 9, 'ben')).toBe(false);
      expect(await repository.findIdsByRegistrant('ben')).toEqual([]);
      expect(await repository.addRegistration(changed(1, 2), 1, 'ben')).toBe(true);
      expect(await repository.addRegistration(changed(2, 2), 1, 'ben')).toBe(true);
      expect(await repository.find(tournamentId(1))).toEqual(changed(1, 2));
      expect((await repository.findIdsByRegistrant('ben')).toSorted()).toEqual([1, 2].map(tournamentId));
      expect(await repository.findIdsByAdministrator('ben')).toEqual([]);

      expect(await repository.removeRegistration(changed(1, 3), 1, 'ben')).toBe(false);
      expect(await repository.findIdsByRegistrant('ben')).toHaveLength(2);
      expect(await repository.removeRegistration(changed(1, 3), 2, 'ben')).toBe(true);
      expect(await repository.find(tournamentId(1))).toEqual(changed(1, 3));
      await repository.forgetRegistration(tournamentId(2), 'ben');
      expect(await repository.findIdsByRegistrant('ben')).toEqual([]);
    });

    it("lists a venue's tournaments, of any status, and only that venue's", async () => {
      const plough = { venueKey: 'the-plough', venueName: 'The Plough' };
      await createAll(
        undrawnTournament({ tournamentId: tournamentId(1), ...at(1) }),
        tournament(2, plough),
        tournament(3, { status: 'complete', champion: 'Ann' }),
        tournament(4, plough),
        tournament(5),
      );
      const list = async (venueKey: string, limit: number, from?: string) =>
        ids(await repository.listByVenue(venueKey, { order: 'latestFirst', from, limit }));

      expect(await list('the-crown', 10)).toEqual([5, 3, 1].map(tournamentId));
      expect(await list('the-plough', 1)).toEqual([tournamentId(4)]);
      expect(await list('the-plough', 10, place(4))).toEqual([tournamentId(2)]);
      expect(await list('nowhere', 10)).toEqual([]);
    });
  });
}
