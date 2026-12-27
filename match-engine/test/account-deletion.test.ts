import { beforeEach, describe, expect, it } from 'vitest';
import { AccountDeletionService, DELETE_BUDGET_MS, type PlayerHistory } from '../src/account-deletion';

let steps: string[];
let now: number;

beforeEach(() => {
  steps = [];
  now = 1_000;
});

/** A history that takes `batches` calls to empty, each taking `ms`. */
function history(name: string, batches: number, ms = 0): PlayerHistory {
  let left = batches;
  return {
    async deleteSome(subject) {
      steps.push(`${name} ${subject}`);
      now += ms;
      left--;
      return left > 0;
    },
  };
}

const remover = (name: string, error?: Error) => ({
  async delete(id: string) {
    steps.push(`${name} ${id}`);
    if (error) throw error;
  },
});

const serviceWith = (histories: PlayerHistory[], users = remover('user'), signIns = remover('signIn')) =>
  new AccountDeletionService(histories, users, signIns, () => now);

describe('AccountDeletionService', () => {
  it('empties every history, then deletes the user, and the sign-in last', async () => {
    const service = serviceWith([history('matches', 2), history('cricket', 1)]);

    expect(await service.delete('alice', 'google_1')).toBe(true);

    expect(steps).toEqual(['matches alice', 'matches alice', 'cricket alice', 'user alice', 'signIn google_1']);
  });

  it('stops when its time is up, keeping the user and sign-in, and carries on when asked again', async () => {
    const service = serviceWith([history('matches', 3, DELETE_BUDGET_MS / 2)]);

    expect(await service.delete('alice', 'google_1')).toBe(false);
    expect(steps).toEqual(['matches alice', 'matches alice']);

    expect(await service.delete('alice', 'google_1')).toBe(true);
    expect(steps.slice(2)).toEqual(['matches alice', 'user alice', 'signIn google_1']);
  });

  it('carries on until the moment its time is up', async () => {
    expect(await serviceWith([history('matches', 2, DELETE_BUDGET_MS - 1)]).delete('alice', 'google_1')).toBe(true);
  });

  it("keeps the sign-in when the user can't be deleted, so the player can try again", async () => {
    const service = serviceWith([], remover('user', new Error('unavailable')));

    await expect(service.delete('alice', 'google_1')).rejects.toThrow('unavailable');
    expect(steps).toEqual(['user alice']);
  });
});
