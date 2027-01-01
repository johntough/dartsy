import { beforeEach, describe, expect, it } from 'vitest';
import { EMPTY_LIFETIME_STATS, type StoredUser, type UserRepository } from '../src/user-repository';

export interface UserContractSubject {
  repository: UserRepository;
  /** Stores a user as it might be after sign-up, profile edits and match-completion's stats updates. */
  seed(user: StoredUser): Promise<void>;
}

const STATS = { ...EMPTY_LIFETIME_STATS, gamesPlayed: 4, gamesWon: 2, highestCheckout: 121 };

function storedUser(change: Partial<StoredUser> = {}): StoredUser {
  return {
    idpSubject: 'player-1',
    email: 'player@example.com',
    name: 'Old Name',
    location: 'Leeds',
    roles: ['ROLE_USER'],
    lifetimeStats: STATS,
    tournamentEmails: true,
    ...change,
  };
}

/**
 * The behaviour UserService relies on from a UserRepository. Run against the in-memory fake (unit, fakes.test.ts) and
 * DynamoDbUserRepository (integration), so the fake the service and handler tests use behaves like the real one.
 */
export function userRepositoryContract(name: string, setUp: () => Promise<UserContractSubject>): void {
  describe(`UserRepository contract: ${name}`, () => {
    let repository: UserRepository;
    let seed: (user: StoredUser) => Promise<void>;

    beforeEach(async () => {
      ({ repository, seed } = await setUp());
    });

    it('deletes a user, stats and all, and only that one', async () => {
      await seed(storedUser());
      await seed(storedUser({ idpSubject: 'player-2' }));

      await repository.delete('player-1');
      await repository.delete('player-1');

      expect(await repository.findById('player-1')).toBeUndefined();
      expect(await repository.findById('player-2')).toEqual(storedUser({ idpSubject: 'player-2' }));
    });

    it('returns undefined for an unknown user', async () => {
      expect(await repository.findById('missing')).toBeUndefined();
    });

    it('creates a user, who reads back with no location or stats yet', async () => {
      const newUser = { idpSubject: 'player-1', email: 'player@example.com', name: 'Player One', roles: ['ROLE_USER'] };

      expect(await repository.create(newUser)).toBe(true);

      expect(await repository.findById('player-1')).toEqual({ ...newUser, location: null, lifetimeStats: null, tournamentEmails: true });
    });

    it('creates a user with no email or name, who reads back with nulls', async () => {
      await repository.create({ idpSubject: 'player-1', email: null, name: null, roles: ['ROLE_USER'] });

      expect(await repository.findById('player-1')).toMatchObject({ email: null, name: null });
    });

    it('does not create over an existing user', async () => {
      await seed(storedUser());

      expect(await repository.create({ idpSubject: 'player-1', email: null, name: 'New', roles: [] })).toBe(false);

      expect(await repository.findById('player-1')).toEqual(storedUser());
    });

    it('changes only name and location in a profile update', async () => {
      await seed(storedUser());

      expect(await repository.updateProfile('player-1', { name: 'New Name', location: 'York' })).toBe(true);

      expect(await repository.findById('player-1')).toEqual(storedUser({ name: 'New Name', location: 'York' }));
    });

    it('turns tournament emails off and on, and changes nothing else', async () => {
      await seed(storedUser());

      expect(await repository.setTournamentEmails('player-1', false)).toBe(true);
      expect(await repository.findById('player-1')).toEqual(storedUser({ tournamentEmails: false }));
      await repository.updateProfile('player-1', { name: 'New Name', location: 'York' });
      expect(await repository.findById('player-1')).toMatchObject({ name: 'New Name', tournamentEmails: false });
      await repository.setTournamentEmails('player-1', true);
      expect(await repository.findById('player-1')).toMatchObject({ tournamentEmails: true });

      expect(await repository.setTournamentEmails('missing', false)).toBe(false);
      expect(await repository.findById('missing')).toBeUndefined();
    });

    it('reads a field updated to null back as null', async () => {
      await seed(storedUser());

      await repository.updateProfile('player-1', { name: null, location: null });

      expect(await repository.findById('player-1')).toEqual(storedUser({ name: null, location: null }));
    });

    it('updates nothing, and creates nothing, for an unknown user', async () => {
      expect(await repository.updateProfile('missing', { name: 'New Name', location: 'York' })).toBe(false);

      expect(await repository.findById('missing')).toBeUndefined();
    });
  });
}
