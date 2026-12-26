import { beforeEach, describe, expect, it } from 'vitest';
import type { StoredLeague } from '../src/league';
import type { LeagueRepository } from '../src/league-service';
import { LEAGUE_ID, SEASON_ID, fixture, listedSeason, storedDivision, storedLeague, storedSeason, uuid } from './fakes';

/**
 * The behaviour LeagueService relies on from a LeagueRepository. Run against the in-memory fake (unit, fakes.test.ts) and
 * DynamoDbLeagueRepository (integration), so they behave alike.
 */
export function leagueRepositoryContract(name: string, setUp: () => Promise<LeagueRepository>): void {
  describe(`LeagueRepository contract: ${name}`, () => {
    let repository: LeagueRepository;

    beforeEach(async () => {
      repository = await setUp();
    });

    const league = (n: number, change: Partial<StoredLeague> = {}) =>
      storedLeague({ leagueId: uuid(n), addresses: [`league-${n}`], ...change });
    const names = (leagues: { name: string }[]) => leagues.map((entry) => entry.name);

    /** Alice's league at version 2, with a draft season. */
    async function withSeason(change: Partial<StoredLeague> = {}): Promise<StoredLeague> {
      await repository.create(storedLeague(change));
      const listing = storedLeague({ ...change, seasons: [listedSeason('draft')], version: 2 });
      expect(await repository.createSeason(listing, 1, storedSeason(), [storedDivision(1), storedDivision(2)])).toBe(true);
      return listing;
    }

    describe('leagues', () => {
      it('stores a new league, and reads it back whole, by ID or through its address', async () => {
        expect(await repository.create(storedLeague())).toBe('created');
        expect(await repository.find(LEAGUE_ID)).toEqual(storedLeague());
        expect(await repository.findIdByAddress('ewdl')).toBe(LEAGUE_ID);
      });

      it('finds nothing for an ID or address nobody has', async () => {
        expect(await repository.find(uuid(99))).toBeUndefined();
        expect(await repository.findIdByAddress('ewdl')).toBeUndefined();
      });

      it('refuses a taken ID before a taken address, and stores nothing', async () => {
        await repository.create(storedLeague());
        expect(await repository.create(storedLeague({ name: 'Other' }))).toBe('idTaken');
        expect(await repository.create(storedLeague({ leagueId: uuid(2) }))).toBe('addressTaken');
        expect((await repository.find(LEAGUE_ID))?.name).toBe('East Leeds Darts');
        expect(await repository.find(uuid(2))).toBeUndefined();
        expect(await repository.findByAdministrator('alice')).toHaveLength(1);
      });

      it('lets only one of two leagues claim an address at the same moment', async () => {
        const outcomes = await Promise.all([1, 2].map((n) => repository.create(league(n, { addresses: ['ewdl'] }))));
        expect(outcomes.toSorted()).toEqual(['addressTaken', 'created']);
      });

      it('replaces a league only from the version stored', async () => {
        await repository.create(storedLeague());
        const renamed = storedLeague({ name: 'Renamed', version: 2 });
        expect(await repository.replace(renamed, 2)).toBe('stale');
        expect(await repository.replace(renamed, 1)).toBe('replaced');
        expect(await repository.find(LEAGUE_ID)).toEqual(renamed);
        expect(await repository.replace(league(9), 1)).toBe('stale');
      });

      it('claims a new address, keeping the old one, but never one that is taken', async () => {
        await repository.create(storedLeague());
        await repository.create(league(2));
        const moved = storedLeague({ addresses: ['new-ewdl', 'ewdl'], version: 2 });
        expect(await repository.replace({ ...moved, addresses: ['league-2', 'ewdl'] }, 1, 'league-2')).toBe('addressTaken');
        expect(await repository.replace(moved, 1, 'new-ewdl')).toBe('replaced');
        expect(await repository.findIdByAddress('new-ewdl')).toBe(LEAGUE_ID);
        expect(await repository.findIdByAddress('ewdl')).toBe(LEAGUE_ID);
        expect(await repository.findIdByAddress('league-2')).toBe(uuid(2));
      });

      it('claims no address for a stale change', async () => {
        await repository.create(storedLeague());
        expect(await repository.replace(storedLeague({ version: 9 }), 8, 'new-ewdl')).toBe('stale');
        expect(await repository.findIdByAddress('new-ewdl')).toBeUndefined();
      });

      it('lists the leagues with a live season, and those only finished, by name; one never live is in neither', async () => {
        await repository.create(league(1, { name: 'Yorkshire', seasons: [listedSeason('live')] }));
        await repository.create(league(2, { name: 'aire Valley', seasons: [listedSeason('complete'), listedSeason('live')] }));
        await repository.create(league(3, { name: 'Old', seasons: [listedSeason('complete')] }));
        await repository.create(league(4, { name: 'Draft', seasons: [listedSeason('draft')] }));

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
        await repository.create(storedLeague({ seasons: [listedSeason('live')] }));
        await repository.replace(storedLeague({ seasons: [listedSeason('draft')], version: 2 }), 1);
        expect(await repository.list('active')).toEqual([]);
      });

      it('finds every league someone runs, whether they made it or not', async () => {
        const alice = storedLeague().administrators[0]!;
        const bob = { adminId: uuid(902), subject: 'bob', name: 'Bob', isCreator: false };
        await repository.create(league(1, { name: 'Hers' }));
        await repository.create(league(2, { name: 'Both', administrators: [alice, bob] }));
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
        expect(await repository.createSeason(storedLeague({ version: 2 }), 1, other, [])).toBe(false);
        expect(await repository.createSeason(storedLeague({ version: 3 }), 2, storedSeason(), [])).toBe(false);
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
      const saved = storedDivision(2, { fixtures: [fixture(1), fixture(2, 't2', 't1')], version: 2 });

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

    describe('deleting a league', () => {
      it("deletes what it holds, in batches, then the league, freeing its addresses and leaving others' alone", async () => {
        await repository.create(league(2));
        const divisions = Array.from({ length: 30 }, (_, index) => storedDivision(1, { division: index + 1 }));
        await repository.create(storedLeague());
        const listing = storedLeague({ addresses: ['ewdl'], version: 2 });
        expect(await repository.createSeason(listing, 1, storedSeason(), divisions)).toBe(true);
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
        await repository.create(storedLeague());
        expect(await repository.deleteSomeContents(LEAGUE_ID)).toBe(false);
      });
    });
  });
}
