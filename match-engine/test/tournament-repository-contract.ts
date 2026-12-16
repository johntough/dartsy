import { beforeEach, describe, expect, it } from 'vitest';
import type { TournamentRepository } from '../src/tournament';
import type { StoredTournament } from '../src/tournament-bracket';
import { storedTournament, tournamentId } from './fakes';

/**
 * The behaviour TournamentService relies on from a TournamentRepository. Run against the in-memory fake (unit,
 * fakes.test.ts) and DynamoDbTournamentRepository (integration), so they behave alike.
 */
export function tournamentRepositoryContract(
  name: string,
  setUp: () => Promise<TournamentRepository>,
): void {
  describe(`TournamentRepository contract: ${name}`, () => {
    let repository: TournamentRepository;

    beforeEach(async () => {
      repository = await setUp();
    });

    /** Tournament n, created on day n of December (so a higher n is newer). */
    const tournament = (n: number, change: Partial<StoredTournament> = {}) =>
      storedTournament({
        tournamentId: tournamentId(n),
        createdAt: `2026-12-${String(n).padStart(2, '0')}T19:00:00.000Z`,
        ...change,
      });
    const ids = (entries: { tournamentId: string }[]) => entries.map((entry) => entry.tournamentId);

    async function createAll(...tournaments: StoredTournament[]): Promise<void> {
      for (const t of tournaments) expect(await repository.create(t)).toBe(true);
    }

    it('stores a new tournament and reads it back whole', async () => {
      const t = tournament(1, { results: [{ top: 3, bottom: 1 }, { walkover: 'bottom' }, null], champion: undefined });

      expect(await repository.create(t)).toBe(true);

      expect(await repository.find(t.tournamentId)).toEqual(t);
    });

    it('finds nothing for an unknown tournament', async () => {
      expect(await repository.find(tournamentId(99))).toBeUndefined();
    });

    it('refuses a second tournament with the same ID, and counts it at its venue once', async () => {
      await createAll(tournament(1));

      expect(await repository.create(tournament(1, { name: 'Other' }))).toBe(false);

      expect((await repository.find(tournamentId(1)))?.name).toBe('Friday Knockout');
      expect((await repository.findVenue('the-crown'))?.tournamentCount).toBe(1);
    });

    it('adds a new venue with its first tournament, and keeps its first spelling as more are added', async () => {
      await createAll(tournament(1, { venueName: 'The Crown' }), tournament(2, { venueName: 'the crown' }));

      expect(await repository.findVenue('the-crown')).toEqual({
        venueKey: 'the-crown',
        displayName: 'The Crown',
        tournamentCount: 2,
        lastTournamentAt: '2026-12-02T19:00:00.000Z',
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
      expect(ids(await repository.list(undefined, 10))).toEqual([tournamentId(2)]);
    });

    it('lists every tournament newest first, at most the limit, carrying on after a given one', async () => {
      await createAll(tournament(2), tournament(5), tournament(1), tournament(4), tournament(3));
      const key = (n: number) => ({ tournamentId: tournamentId(n), createdAt: tournament(n).createdAt });

      expect(ids(await repository.list(undefined, 10))).toEqual([5, 4, 3, 2, 1].map(tournamentId));
      expect(ids(await repository.list(undefined, 2))).toEqual([5, 4].map(tournamentId));
      expect(ids(await repository.list(key(4), 2))).toEqual([3, 2].map(tournamentId));
      expect(ids(await repository.list(key(2), 2))).toEqual([tournamentId(1)]);
    });

    it('lists each tournament as a summary, with its champion once it has one', async () => {
      await createAll(tournament(1), tournament(2, { status: 'complete', champion: 'Cat' }));

      expect(await repository.list(undefined, 10)).toEqual([
        {
          tournamentId: tournamentId(2),
          name: 'Friday Knockout',
          venueKey: 'the-crown',
          venueName: 'The Crown',
          creatorName: 'Alice',
          createdAt: '2026-12-02T19:00:00.000Z',
          playerCount: 4,
          status: 'complete',
          champion: 'Cat',
        },
        expect.objectContaining({ tournamentId: tournamentId(1), status: 'inProgress', champion: null }),
      ]);
    });

    it("lists a venue's tournaments newest first, and only that venue's", async () => {
      const plough = { venueKey: 'the-plough', venueName: 'The Plough' };
      await createAll(tournament(1), tournament(2, plough), tournament(3), tournament(4, plough), tournament(5));
      const key = (n: number) => ({ tournamentId: tournamentId(n), createdAt: tournament(n).createdAt });

      expect(ids(await repository.listByVenue('the-crown', undefined, 10))).toEqual([5, 3, 1].map(tournamentId));
      expect(ids(await repository.listByVenue('the-plough', undefined, 1))).toEqual([tournamentId(4)]);
      expect(ids(await repository.listByVenue('the-plough', key(4), 10))).toEqual([tournamentId(2)]);
      expect(await repository.listByVenue('nowhere', undefined, 10)).toEqual([]);
    });

  });
}
