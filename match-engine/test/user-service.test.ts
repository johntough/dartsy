import { beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '@dartsy/shared/http';
import { EMPTY_LIFETIME_STATS, type StoredUser } from '../src/user-repository';
import { UserService } from '../src/user-service';
import { FakeUserInfoClient, FakeUserRepository } from './fakes';

let repository: FakeUserRepository;
let userInfo: FakeUserInfoClient;
let service: UserService;

beforeEach(() => {
  repository = new FakeUserRepository();
  userInfo = new FakeUserInfoClient({ email: 'player@example.com', name: 'Player One' });
  service = new UserService(repository, userInfo);
});

function storedUser(change: Partial<StoredUser> = {}): StoredUser {
  return {
    idpSubject: 'player-1',
    email: 'player@example.com',
    name: 'Old Name',
    location: null,
    roles: ['ROLE_USER'],
    lifetimeStats: { ...EMPTY_LIFETIME_STATS },
    tournamentEmails: true,
    ...change,
  };
}

describe('findOrRegister', () => {
  it('returns an existing user without calling userInfo or creating', async () => {
    repository.users.set('player-1', storedUser());

    expect(await service.findOrRegister('player-1', 'access-token')).toEqual(storedUser());
    expect(userInfo.tokens).toEqual([]);
    expect(repository.created).toEqual([]);
  });

  it("creates a new user from userInfo, fetched with the caller's own token", async () => {
    const created = await service.findOrRegister('player-1', 'access-token');

    expect(userInfo.tokens).toEqual(['access-token']);
    // Created as sent, so it isn't read back.
    expect(repository.findByIdCalls).toBe(1);
    expect(repository.created).toEqual([
      { idpSubject: 'player-1', email: 'player@example.com', name: 'Player One', roles: ['ROLE_USER'] },
    ]);
    expect(created).toEqual({
      idpSubject: 'player-1',
      email: 'player@example.com',
      name: 'Player One',
      location: null,
      roles: ['ROLE_USER'],
      lifetimeStats: null,
      tournamentEmails: true,
    });
  });

  it('calls userInfo only on the first call', async () => {
    await service.findOrRegister('player-1', 'access-token');
    await service.findOrRegister('player-1', 'access-token');

    expect(userInfo.tokens).toHaveLength(1);
    expect(repository.created).toHaveLength(1);
  });

  it('returns the stored user when a concurrent sign-in won the race', async () => {
    repository.createdConcurrently = storedUser({ name: 'From the other tab' });

    expect(await service.findOrRegister('player-1', 'access-token')).toEqual(storedUser({ name: 'From the other tab' }));
    expect(repository.findByIdCalls).toBe(2);
    expect(repository.created).toEqual([]);
  });

  it('throws when the stored user cannot be read after a lost race', async () => {
    repository.create = async () => false;

    await expect(service.findOrRegister('player-1', 'access-token')).rejects.toThrow('could not be read');
  });

  it('creates nothing when userInfo fails', async () => {
    userInfo.info = undefined;

    await expect(service.findOrRegister('player-1', 'access-token')).rejects.toThrow('userInfo unavailable');
    expect(repository.created).toEqual([]);
  });
});

describe('updateProfile', () => {
  it('changes only name and location', async () => {
    repository.users.set('player-1', storedUser({ lifetimeStats: { ...EMPTY_LIFETIME_STATS, gamesPlayed: 5 } }));

    await service.updateProfile('player-1', { name: 'New Name', location: 'York' });

    expect(repository.users.get('player-1')).toEqual(
      storedUser({ name: 'New Name', location: 'York', lifetimeStats: { ...EMPTY_LIFETIME_STATS, gamesPlayed: 5 } }),
    );
  });

  it('returns 404 for an unregistered user', async () => {
    const promise = service.updateProfile('player-1', { name: 'New Name', location: null });

    await expect(promise).rejects.toBeInstanceOf(HttpError);
    await expect(promise).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('setTournamentEmails', () => {
  it('changes only that', async () => {
    repository.users.set('player-1', storedUser());
    await service.setTournamentEmails('player-1', false);
    expect(repository.users.get('player-1')).toEqual(storedUser({ tournamentEmails: false }));
  });

  it('returns 404 for an unregistered user', async () => {
    await expect(service.setTournamentEmails('player-1', false)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('getLifetimeStats', () => {
  it("returns the user's stats", async () => {
    const stats = { ...EMPTY_LIFETIME_STATS, gamesPlayed: 3, gamesWon: 1 };
    repository.users.set('player-1', storedUser({ lifetimeStats: stats }));

    expect(await service.getLifetimeStats('player-1')).toEqual(stats);
  });

  it('returns zeros for a user without stats, and for an unknown user', async () => {
    repository.users.set('player-1', storedUser({ lifetimeStats: null }));

    expect(await service.getLifetimeStats('player-1')).toEqual(EMPTY_LIFETIME_STATS);
    expect(await service.getLifetimeStats('nobody')).toEqual(EMPTY_LIFETIME_STATS);
  });
});
