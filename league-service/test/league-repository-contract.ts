import { beforeEach, describe, expect, it } from 'vitest';
import type { StoredCode } from '@dartsy/shared/creation-codes';
import type { StoredLeague } from '../src/league';
import type { LeagueRepository } from '../src/league-service';
import { LEAGUE_ID, SEASON_ID, fixture, freeWeek, listedSeason, storedCode, storedDivision, storedLeague, storedPlayOff, storedResult, storedSeason, uuid } from './fakes';

const AT = '2026-12-27T12:00:00.000Z';

type AddCode = (codeHash: string, code: StoredCode) => Promise<unknown>;
type SetUp = () => Promise<{ repository: LeagueRepository; addCode: AddCode }>;

/**
 * The behaviour LeagueService relies on from a LeagueRepository. Run against the in-memory fake (unit, fakes.test.ts) and
 * DynamoDbLeagueRepository (integration), so they behave alike.
 */
export function leagueRepositoryContract(name: string, setUp: SetUp): void {
  describe(`LeagueRepository contract: ${name}`, () => {
    let repository: LeagueRepository;
    let addCode: AddCode;

    beforeEach(async () => {
      ({ repository, addCode } = await setUp());
    });

    /** With a new code. */
    async function create(stored: StoredLeague) {
      const codeHash = crypto.randomUUID();
      await addCode(codeHash, storedCode());
      return repository.create(stored, { codeHash, usedAt: AT });
    }

    const league = (n: number, change: Partial<StoredLeague> = {}) =>
      storedLeague({ leagueId: uuid(n), addresses: [`league-${n}`], ...change });
    const names = (leagues: { name: string }[]) => leagues.map((entry) => entry.name);

    /** Alice's league at version 2, with a draft season. */
    async function withSeason(change: Partial<StoredLeague> = {}): Promise<StoredLeague> {
      await create(storedLeague(change));
      const listing = storedLeague({ ...change, seasons: [listedSeason('draft')], version: 2 });
      expect(await repository.createSeason(listing, 1, storedSeason(), [storedDivision(1), storedDivision(2)])).toBe('created');
      return listing;
    }

    describe('codes', () => {
      const used = { codeHash: 'one', usedAt: AT };

      it('uses one up with the league it makes, after a taken ID and before a taken address', async () => {
        await addCode('one', storedCode());
        expect(await repository.findCode('one')).toMatchObject({ kind: 'league', note: 'EWDL' });

        expect(await repository.create(storedLeague(), used)).toBe('created');
        expect(await repository.findCode('one')).toMatchObject({ usedAt: AT, usedFor: LEAGUE_ID });
        expect(await repository.create(storedLeague(), used)).toBe('idTaken');
        expect(await repository.create(league(2, { addresses: ['ewdl'] }), used)).toBe('codeRefused');
        expect(await repository.create(league(2), used)).toBe('codeRefused');
        expect(await repository.find(uuid(2))).toBeUndefined();
        expect(await repository.findIdByAddress('league-2')).toBeUndefined();
      });

      it("isn't used up by a league that can't be made", async () => {
        await create(storedLeague());
        await addCode('one', storedCode());
        expect(await repository.create(league(2, { addresses: ['ewdl'] }), used)).toBe('addressTaken');
        expect(await repository.create(league(2), used)).toBe('created');
      });

      it('makes only one of two leagues at the same moment', async () => {
        await addCode('one', storedCode());
        const outcomes = await Promise.all([1, 2].map((n) => repository.create(league(n), used)));
        expect(outcomes.toSorted()).toEqual(['codeRefused', 'created']);
      });

      it('makes nothing once it has expired or been cancelled, or if it was never made', async () => {
        await addCode('expired', storedCode({ validUntil: AT }));
        await addCode('cancelled', storedCode({ cancelledAt: AT }));
        for (const codeHash of ['expired', 'cancelled', 'unknown']) {
          expect(await repository.create(storedLeague(), { codeHash, usedAt: AT }), codeHash).toBe('codeRefused');
        }
        expect(await repository.findCode('unknown')).toBeUndefined();
        expect(await repository.find(LEAGUE_ID)).toBeUndefined();
      });

      it('makes a season, once, unless the league has changed', async () => {
        await create(storedLeague());
        await addCode('one', storedCode());
        const next = storedLeague({ version: 2 });
        const make = (from: number) => repository.createSeason({ ...next, version: from + 1 }, from, storedSeason(), [storedDivision(1)], used);

        expect(await make(9)).toBe('stale');
        expect((await repository.findCode('one'))?.usedAt).toBeUndefined();
        expect(await make(1)).toBe('created');
        expect(await repository.findCode('one')).toMatchObject({ usedAt: AT, usedFor: `${LEAGUE_ID}/${SEASON_ID}` });
        const another = storedSeason({ seasonId: uuid(102) });
        expect(await repository.createSeason(storedLeague({ version: 3 }), 2, another, [], used)).toBe('codeRefused');
        expect(await repository.findSeason(LEAGUE_ID, uuid(102))).toBeUndefined();
        expect((await repository.find(LEAGUE_ID))?.version).toBe(2);
      });
    });

    describe('leagues', () => {
      it('stores a new league, and reads it back whole, by ID or through its address', async () => {
        expect(await create(storedLeague())).toBe('created');
        expect(await repository.find(LEAGUE_ID)).toEqual(storedLeague());
        expect(await repository.findIdByAddress('ewdl')).toBe(LEAGUE_ID);
      });

      it('finds nothing for an ID or address nobody has', async () => {
        expect(await repository.find(uuid(99))).toBeUndefined();
        expect(await repository.findIdByAddress('ewdl')).toBeUndefined();
      });

      it('refuses a taken ID before a taken address, and stores nothing', async () => {
        await create(storedLeague());
        expect(await create(storedLeague({ name: 'Other' }))).toBe('idTaken');
        expect(await create(storedLeague({ leagueId: uuid(2) }))).toBe('addressTaken');
        expect((await repository.find(LEAGUE_ID))?.name).toBe('East Leeds Darts');
        expect(await repository.find(uuid(2))).toBeUndefined();
        expect(await repository.findByAdministrator('alice')).toHaveLength(1);
      });

      it('lets only one of two leagues claim an address at the same moment', async () => {
        const outcomes = await Promise.all([1, 2].map((n) => create(league(n, { addresses: ['ewdl'] }))));
        expect(outcomes.toSorted()).toEqual(['addressTaken', 'created']);
      });

      it('replaces a league only from the version stored', async () => {
        await create(storedLeague());
        const renamed = storedLeague({ name: 'Renamed', version: 2 });
        expect(await repository.replace(renamed, 2)).toBe('stale');
        expect(await repository.replace(renamed, 1)).toBe('replaced');
        expect(await repository.find(LEAGUE_ID)).toEqual(renamed);
        expect(await repository.replace(league(9), 1)).toBe('stale');
      });

      it('claims a new address, keeping the old one, but never one that is taken', async () => {
        await create(storedLeague());
        await create(league(2));
        const moved = storedLeague({ addresses: ['new-ewdl', 'ewdl'], version: 2 });
        expect(await repository.replace({ ...moved, addresses: ['league-2', 'ewdl'] }, 1, 'league-2')).toBe('addressTaken');
        expect(await repository.replace(moved, 1, 'new-ewdl')).toBe('replaced');
        expect(await repository.findIdByAddress('new-ewdl')).toBe(LEAGUE_ID);
        expect(await repository.findIdByAddress('ewdl')).toBe(LEAGUE_ID);
        expect(await repository.findIdByAddress('league-2')).toBe(uuid(2));
      });

      it('claims no address for a stale change', async () => {
        await create(storedLeague());
        expect(await repository.replace(storedLeague({ version: 9 }), 8, 'new-ewdl')).toBe('stale');
        expect(await repository.findIdByAddress('new-ewdl')).toBeUndefined();
      });

      it('lists the leagues with a live season, and those only finished, by name; one never live is in neither', async () => {
        await create(league(1, { name: 'Yorkshire', seasons: [listedSeason('live')] }));
        await create(league(2, { name: 'aire Valley', seasons: [listedSeason('complete'), listedSeason('live')] }));
        await create(league(3, { name: 'Old', seasons: [listedSeason('complete')] }));
        await create(league(4, { name: 'Draft', seasons: [listedSeason('draft')] }));

        expect(names(await repository.list('active'))).toEqual(['aire Valley', 'Yorkshire']);
        expect(await repository.list('finished')).toEqual([
          {
            leagueId: uuid(3),
            address: 'league-3',
            name: 'Old',
            creatorName: 'Alice',
            season: { name: '2027', status: 'complete' },
            divisionCount: 2,
            teamCount: 5,
          },
        ]);
      });

      it('takes a league off the lists when it goes back to a draft', async () => {
        await create(storedLeague({ seasons: [listedSeason('live')] }));
        await repository.replace(storedLeague({ seasons: [listedSeason('draft')], version: 2 }), 1);
        expect(await repository.list('active')).toEqual([]);
      });

      it('finds every league someone runs, whether they made it or not', async () => {
        const alice = storedLeague().administrators[0]!;
        const bob = { adminId: uuid(902), subject: 'bob', name: 'Bob', isCreator: false };
        await create(league(1, { name: 'Hers' }));
        await create(league(2, { name: 'Both', administrators: [alice, bob] }));
        expect(names(await repository.findByAdministrator('alice')).toSorted()).toEqual(['Both', 'Hers']);
        expect(names(await repository.findByAdministrator('bob'))).toEqual(['Both']);
        expect(await repository.findByAdministrator('carol')).toEqual([]);
      });
    });

    describe('seasons', () => {
      it('stores a season and its divisions with the league that lists it', async () => {
        const listing = await withSeason();
        expect(await repository.find(LEAGUE_ID)).toEqual(listing);
        expect(await repository.findSeason(LEAGUE_ID, SEASON_ID)).toEqual(storedSeason());
        expect(await repository.findDivision(LEAGUE_ID, SEASON_ID, 2)).toEqual(storedDivision(2));
        expect(await repository.findDivision(LEAGUE_ID, SEASON_ID, 3)).toBeUndefined();
        expect(await repository.findSeason(LEAGUE_ID, uuid(199))).toBeUndefined();
      });

      it('stores no season if the league has changed, or the season is there already', async () => {
        await withSeason();
        const other = storedSeason({ seasonId: uuid(102) });
        expect(await repository.createSeason(storedLeague({ version: 2 }), 1, other, [])).toBe('stale');
        expect(await repository.createSeason(storedLeague({ version: 3 }), 2, storedSeason(), [])).toBe('stale');
        expect(await repository.findSeason(LEAGUE_ID, uuid(102))).toBeUndefined();
        expect((await repository.find(LEAGUE_ID))?.version).toBe(2);
      });

      it('replaces a season with its league, only if neither has changed', async () => {
        await withSeason();
        const live = storedSeason({ status: 'live', version: 2 });
        const listing = storedLeague({ seasons: [listedSeason('live')], version: 3 });
        expect(await repository.replaceSeason(listing, 1, live, 1)).toBe(false);
        expect(await repository.replaceSeason(listing, 2, live, 2)).toBe(false);
        expect((await repository.find(LEAGUE_ID))?.version).toBe(2);
        expect(await repository.replaceSeason(listing, 2, live, 1)).toBe(true);
        expect(await repository.findSeason(LEAGUE_ID, SEASON_ID)).toEqual(live);
        expect(await repository.find(LEAGUE_ID)).toEqual(listing);
      });

      it('deletes a season and its divisions, only if nothing has changed', async () => {
        await withSeason();
        const without = storedLeague({ version: 3 });
        expect(await repository.deleteSeason(without, 1, storedSeason())).toBe(false);
        expect(await repository.deleteSeason(without, 2, storedSeason({ version: 2 }))).toBe(false);
        expect(await repository.deleteSeason(without, 2, storedSeason())).toBe(true);
        expect(await repository.find(LEAGUE_ID)).toEqual(without);
        expect(await repository.findSeason(LEAGUE_ID, SEASON_ID)).toBeUndefined();
        expect(await repository.findDivision(LEAGUE_ID, SEASON_ID, 1)).toBeUndefined();
        expect(await repository.findDivision(LEAGUE_ID, SEASON_ID, 2)).toBeUndefined();
      });
    });

    describe('divisions', () => {
      const saved = storedDivision(2, { fixtures: [fixture(1), fixture(2, 't2', 't1')], freeWeeks: [freeWeek(1), freeWeek(2, '2027-01-18', 't1')], version: 2 });

      it("saves a division's fixtures, and their number on its season", async () => {
        await withSeason();
        expect(await repository.saveFixtures(saved, 1, 'draft')).toBe(true);
        expect(await repository.findDivision(LEAGUE_ID, SEASON_ID, 2)).toEqual(saved);
        expect(await repository.findSeason(LEAGUE_ID, SEASON_ID)).toEqual(storedSeason({ fixtureCounts: [0, 2], version: 2 }));
      });

      it("saves none over a newer version, or once the season's status has changed, or it has gone", async () => {
        await withSeason();
        expect(await repository.saveFixtures(saved, 2, 'draft')).toBe(false);
        expect(await repository.saveFixtures(saved, 1, 'live')).toBe(false);
        expect(await repository.saveFixtures({ ...saved, seasonId: uuid(199) }, 1, 'draft')).toBe(false);
        expect(await repository.findSeason(LEAGUE_ID, SEASON_ID)).toEqual(storedSeason());
        expect(await repository.findDivision(LEAGUE_ID, SEASON_ID, 2)).toEqual(storedDivision(2));
      });

      it('replaces a division with its league, only if neither has changed', async () => {
        await withSeason();
        const renamed = storedDivision(1, { teams: [{ teamId: 't1', name: 'Red Lion A' }], version: 2 });
        const updated = storedLeague({ setup: { divisions: [['Red Lion A']], rules: storedLeague().setup.rules }, version: 3 });
        expect(await repository.replaceTeams(updated, 1, renamed, 1)).toBe(false);
        expect(await repository.replaceTeams(updated, 2, renamed, 2)).toBe(false);
        expect(await repository.replaceTeams(updated, 2, renamed, 1)).toBe(true);
        expect(await repository.findDivision(LEAGUE_ID, SEASON_ID, 1)).toEqual(renamed);
        expect(await repository.find(LEAGUE_ID)).toEqual(updated);
      });
    });

    describe('results', () => {
      /** A live season, at version 2, with no results. */
      async function withLiveSeason(): Promise<void> {
        await withSeason();
        const listing = storedLeague({ seasons: [listedSeason('live')], version: 3 });
        await repository.replaceSeason(listing, 2, storedSeason({ status: 'live', version: 2 }), 1);
      }
      const played = async (division = 1) => (await repository.findPlayedDivision(LEAGUE_ID, SEASON_ID, division))?.results;
      const season = () => repository.findSeason(LEAGUE_ID, SEASON_ID);

      it("stores, replaces and clears one, counting it on the season, whose version goes up each time", async () => {
        await withLiveSeason();
        const entries = { oneEighties: [{ teamId: 't1', player: 'Dave', count: 2 }] };
        expect(await repository.saveResult(storedResult(1, entries), null)).toBe(true);
        expect(await repository.findPlayedDivision(LEAGUE_ID, SEASON_ID, 1)).toEqual({
          division: storedDivision(1),
          results: [storedResult(1, entries)],
        });
        expect(await season()).toMatchObject({ resultCount: 1, version: 3 });

        const edited = storedResult(1, { score: { home: 6, away: 6 }, changeId: 'change-2' });
        expect(await repository.saveResult(edited, 'change-1')).toBe(true);
        expect(await played()).toEqual([edited]);
        expect(await season()).toMatchObject({ resultCount: 1, version: 4 });

        expect(await repository.clearResult(edited)).toBe(true);
        expect(await played()).toEqual([]);
        expect(await season()).toMatchObject({ resultCount: 0, version: 5 });
      });

      it('changes nothing if the one stored is not the one expected', async () => {
        await withLiveSeason();
        const other = storedResult(1, { changeId: 'change-9' });
        expect(await repository.saveResult(other, 'change-1')).toBe(false);
        expect(await repository.clearResult(other)).toBe(false);
        await repository.saveResult(storedResult(1), null);
        expect(await repository.saveResult(other, null)).toBe(false);
        expect(await repository.saveResult(other, 'change-8')).toBe(false);
        expect(await repository.clearResult(other)).toBe(false);
        expect(await played()).toEqual([storedResult(1)]);
        expect(await season()).toMatchObject({ resultCount: 1, version: 3 });
      });

      it('changes nothing unless the season is live', async () => {
        await withLiveSeason();
        await repository.saveResult(storedResult(1), null);
        const listing = storedLeague({ seasons: [listedSeason('complete')], version: 4 });
        await repository.replaceSeason(listing, 3, storedSeason({ status: 'complete', resultCount: 1, version: 4 }), 3);
        expect(await repository.saveResult(storedResult(2), null)).toBe(false);
        expect(await repository.saveResult(storedResult(1, { changeId: 'change-2' }), 'change-1')).toBe(false);
        expect(await repository.clearResult(storedResult(1))).toBe(false);
        expect(await repository.saveResult(storedResult(1, { seasonId: uuid(199) }), null)).toBe(false);
        expect(await played()).toEqual([storedResult(1)]);
      });

      it("keeps a division's from the others', and finds none for a division that isn't there", async () => {
        await withLiveSeason();
        await repository.saveResult(storedResult(1, { division: 2 }), null);
        expect(await played(1)).toEqual([]);
        expect(await played(2)).toHaveLength(1);
        expect(await played(3)).toBeUndefined();
      });

      it('takes results of different matches at the same moment, and one of two for the same match', async () => {
        await withLiveSeason();
        const outcomes = await Promise.all([1, 2, 3].map((n) => repository.saveResult(storedResult(n), null)));
        expect(outcomes).toEqual([true, true, true]);
        expect((await season())?.resultCount).toBe(3);
        const same = await Promise.all(['a', 'b'].map((changeId) => repository.saveResult(storedResult(4, { changeId }), null)));
        expect(same.toSorted()).toEqual([false, true]);
        expect((await season())?.resultCount).toBe(4);
      });

      it('go with their league', async () => {
        await withLiveSeason();
        await repository.saveResult(storedResult(1), null);
        while (await repository.deleteSomeContents(LEAGUE_ID));
        await repository.createSeason(storedLeague({ version: 4 }), 3, storedSeason(), [storedDivision(1)]);
        expect(await played()).toEqual([]);
      });
    });

    describe('administrators', () => {
      const alice = storedLeague().administrators[0]!;
      const bob = { adminId: uuid(902), subject: 'bob', name: 'Bob', isCreator: false };
      const invitation = {
        invitationId: uuid(801),
        codeHash: 'hash-1',
        createdAt: '2026-12-26T12:00:00.000Z',
        expiresAt: '2027-01-02T12:00:00.000Z',
      };
      const invited = storedLeague({ invitations: [invitation], version: 2 });

      it('stores an invitation, found by its hash, only if the league has not changed', async () => {
        await create(storedLeague());
        expect(await repository.addInvitation(invited, 2, invitation)).toBe(false);
        expect(await repository.findIdByInvitation('hash-1')).toBeUndefined();
        expect(await repository.addInvitation(invited, 1, invitation)).toBe(true);
        expect(await repository.findIdByInvitation('hash-1')).toBe(LEAGUE_ID);
        expect(await repository.find(LEAGUE_ID)).toEqual(invited);
      });

      it('cancels one on the same terms', async () => {
        await create(storedLeague());
        await repository.addInvitation(invited, 1, invitation);
        const without = storedLeague({ version: 3 });
        expect(await repository.removeInvitation(without, 1, invitation)).toBe(false);
        expect(await repository.findIdByInvitation('hash-1')).toBe(LEAGUE_ID);
        expect(await repository.removeInvitation(without, 2, invitation)).toBe(true);
        expect(await repository.findIdByInvitation('hash-1')).toBeUndefined();
        expect(await repository.find(LEAGUE_ID)).toEqual(without);
      });

      it('adds and removes an administrator, whose list the league is then in or not', async () => {
        await create(storedLeague());
        const joined = storedLeague({ administrators: [alice, bob], version: 2 });
        expect(await repository.addAdministrator(joined, 2, bob)).toBe(false);
        expect(await repository.findByAdministrator('bob')).toEqual([]);
        expect(await repository.addAdministrator(joined, 1, bob)).toBe(true);
        expect(await repository.findByAdministrator('bob')).toEqual([joined]);

        const left = storedLeague({ version: 3 });
        expect(await repository.removeAdministrator(left, 1, bob)).toBe(false);
        expect(await repository.findByAdministrator('bob')).toHaveLength(1);
        expect(await repository.removeAdministrator(left, 2, bob)).toBe(true);
        expect(await repository.findByAdministrator('bob')).toEqual([]);
        expect(await repository.findByAdministrator('alice')).toEqual([left]);
      });

      it('adds only one of two at the same moment', async () => {
        await create(storedLeague());
        const people = [bob, { ...bob, adminId: uuid(903), subject: 'carol' }];
        const outcomes = await Promise.all(
          people.map((person) => repository.addAdministrator(storedLeague({ administrators: [alice, person], version: 2 }), 1, person)),
        );
        expect(outcomes.toSorted()).toEqual([false, true]);
        expect((await repository.find(LEAGUE_ID))?.administrators).toHaveLength(2);
      });

      it('deletes the invitations with the league', async () => {
        await create(storedLeague());
        await repository.addInvitation(invited, 1, invitation);
        expect(await repository.delete(invited)).toBe(true);
        expect(await repository.findIdByInvitation('hash-1')).toBeUndefined();
      });
    });

    describe('play-offs', () => {
      async function withFinishedSeason(): Promise<void> {
        await withSeason();
        const listing = storedLeague({ seasons: [listedSeason('complete')], version: 3 });
        await repository.replaceSeason(listing, 2, storedSeason({ status: 'complete', version: 2 }), 1);
      }
      const found = () => repository.findPlayOffs(LEAGUE_ID, SEASON_ID, true);
      const version = async () => (await repository.findSeason(LEAGUE_ID, SEASON_ID, true))?.version;
      const RESULT = { score: { home: 7, away: 5 }, oneEighties: [{ teamId: '1/t1', player: 'Dave', count: 2 }], checkouts: [], bestLegs: [] };

      it("stores, replaces and deletes one, and the season's version goes up each time", async () => {
        await withFinishedSeason();
        expect(await repository.savePlayOff(storedPlayOff(1), null)).toBe(true);
        expect(await found()).toEqual([storedPlayOff(1)]);
        const played = storedPlayOff(1, { result: RESULT, changeId: 'change-2' });
        expect(await repository.savePlayOff(played, 'change-1')).toBe(true);
        expect(await repository.savePlayOff(storedPlayOff(2), null)).toBe(true);
        expect((await found()).toSorted((a, b) => a.playOffId.localeCompare(b.playOffId))).toEqual([played, storedPlayOff(2)]);
        expect(await repository.deletePlayOff(played)).toBe(true);
        expect(await repository.findPlayOffs(LEAGUE_ID, SEASON_ID)).toHaveLength(1);
        expect(await version()).toBe(6);
        // In no division's results.
        expect((await repository.findPlayedDivision(LEAGUE_ID, SEASON_ID, 1))!.results).toEqual([]);
        expect(await repository.findPlayOffs(LEAGUE_ID, uuid(199))).toEqual([]);
      });

      it('changes nothing if the one stored is not the one expected', async () => {
        await withFinishedSeason();
        const other = storedPlayOff(1, { changeId: 'change-9' });
        expect(await repository.savePlayOff(other, 'change-1')).toBe(false);
        expect(await repository.deletePlayOff(other)).toBe(false);
        await repository.savePlayOff(storedPlayOff(1), null);
        expect(await repository.savePlayOff(other, null)).toBe(false);
        expect(await repository.savePlayOff(other, 'change-8')).toBe(false);
        expect(await repository.deletePlayOff(other)).toBe(false);
        expect(await found()).toEqual([storedPlayOff(1)]);
        expect(await version()).toBe(3);
      });

      it('changes nothing unless the season has finished', async () => {
        await withFinishedSeason();
        await repository.savePlayOff(storedPlayOff(1), null);
        const listing = storedLeague({ seasons: [listedSeason('live')], version: 4 });
        expect(await repository.replaceSeason(listing, 3, storedSeason({ status: 'live', version: 4 }), 3)).toBe(true);
        expect(await repository.savePlayOff(storedPlayOff(2), null)).toBe(false);
        expect(await repository.deletePlayOff(storedPlayOff(1))).toBe(false);
        expect(await repository.savePlayOff(storedPlayOff(1, { seasonId: uuid(199) }), null)).toBe(false);
        expect(await found()).toEqual([storedPlayOff(1)]);
      });

      it('lose the name of an administrator who has gone, and go with their league', async () => {
        await withFinishedSeason();
        await repository.savePlayOff(storedPlayOff(1), null);
        await repository.savePlayOff(storedPlayOff(2, { changedBy: 'Bob' }), null);
        await repository.replaceChangedBy(LEAGUE_ID, 'Alice', 'Deleted player');
        expect((await found()).map(({ changedBy }) => changedBy).toSorted()).toEqual(['Bob', 'Deleted player']);
        while (await repository.deleteSomeContents(LEAGUE_ID));
        expect(await found()).toEqual([]);
      });
    });

    it("changes who last changed a league's results, where it's them, and nothing else", async () => {
      await create(storedLeague());
      const live = storedLeague({ seasons: [listedSeason('live')], version: 2 });
      await repository.createSeason(live, 1, storedSeason({ status: 'live' }), [storedDivision(1), storedDivision(2)]);
      const results = Array.from({ length: 27 }, (_, i) => storedResult(i + 1, { changedBy: i === 0 ? 'Bob' : 'Alice' }));
      for (const result of results) expect(await repository.saveResult(result, null)).toBe(true);

      await repository.replaceChangedBy(LEAGUE_ID, 'Alice', 'Deleted player');

      const after = (await repository.findPlayedDivision(LEAGUE_ID, SEASON_ID, results[0]!.division, true))!.results;
      const byId = (a: { fixtureId: string }, b: { fixtureId: string }) => a.fixtureId.localeCompare(b.fixtureId);
      expect(after.toSorted(byId)).toEqual(
        results.map((result) => (result.changedBy === 'Alice' ? { ...result, changedBy: 'Deleted player' } : result)).toSorted(byId),
      );
    });

    describe('deleting a league', () => {
      it("deletes what it holds, in batches, then the league, freeing its addresses and leaving others' alone", async () => {
        await create(league(2));
        const divisions = Array.from({ length: 30 }, (_, index) => storedDivision(1, { division: index + 1 }));
        await create(storedLeague());
        const listing = storedLeague({ addresses: ['ewdl'], version: 2 });
        expect(await repository.createSeason(listing, 1, storedSeason(), divisions)).toBe('created');
        const moved = storedLeague({ addresses: ['new-ewdl', 'ewdl'], version: 3 });
        await repository.replace(moved, 2, 'new-ewdl');

        expect(await repository.deleteSomeContents(LEAGUE_ID)).toBe(true);
        expect(await repository.find(LEAGUE_ID)).toEqual(moved);
        expect(await repository.findByAdministrator('alice')).toHaveLength(2);
        while (await repository.deleteSomeContents(LEAGUE_ID));
        expect(await repository.findSeason(LEAGUE_ID, SEASON_ID)).toBeUndefined();
        expect(await repository.findDivision(LEAGUE_ID, SEASON_ID, 30)).toBeUndefined();

        expect(await repository.delete({ ...moved, version: 2 })).toBe(false);
        expect(await repository.delete(moved)).toBe(true);
        expect(await repository.find(LEAGUE_ID)).toBeUndefined();
        expect(await repository.findIdByAddress('ewdl')).toBeUndefined();
        expect(await repository.findIdByAddress('new-ewdl')).toBeUndefined();
        expect((await repository.findByAdministrator('alice')).map((entry) => entry.leagueId)).toEqual([uuid(2)]);
      });

      it('has nothing to delete in a league with no seasons', async () => {
        await create(storedLeague());
        expect(await repository.deleteSomeContents(LEAGUE_ID)).toBe(false);
      });
    });
  });
}
