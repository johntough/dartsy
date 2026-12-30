import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from '@dartsy/shared/http';
import { hashSecret } from '@dartsy/shared/secrets';
import { AdministratorService } from '../src/administrator-service';
import { BoardService } from '../src/board-service';
import { logger } from '../src/config';
import { StoredTournamentSchema, TournamentService } from '../src/tournament';
import type { StoredTournament } from '../src/tournament-bracket';
import { FakeBoardRepository, FakeTournamentRepository, scoringOf, storedTournament, tournamentId, undrawnTournament } from './fakes';

const ID = tournamentId(1);
const START = Date.parse('2026-12-16T20:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const BEN = { adminId: 'admin-ben', subject: 'ben', name: 'Ben' };
const CAZ = { adminId: 'admin-caz', subject: 'caz', name: 'Caz' };

async function rejection(promise: Promise<unknown>): Promise<HttpError> {
  const error = await promise.then(() => undefined, (reason: unknown) => reason);
  if (error instanceof HttpError) return error;
  throw error ?? new Error('expected a rejection');
}
const status = async (promise: Promise<unknown>) => (await rejection(promise)).statusCode;

let now: number;
let repository: FakeTournamentRepository;
let service: AdministratorService;

beforeEach(() => {
  now = START;
  repository = new FakeTournamentRepository();
  service = new AdministratorService(repository, () => new Date(now));
});
afterEach(() => {
  vi.restoreAllMocks();
  // A change must be made to the tournament as it is now, and an invitation just used must be seen to be.
  expect(repository.finds.every(({ consistent }) => consistent)).toBe(true);
});

const stored = () => repository.tournaments.get(ID)!;
/** Stores a tournament of Alice's, helped by `administrators`. */
function seed(administrators: (typeof BEN)[] = [], change: Partial<StoredTournament> = {}): StoredTournament {
  const tournament = storedTournament({ version: 4, ...(administrators.length > 0 && { administrators }), ...change });
  repository.store(tournament);
  for (const { subject } of administrators) repository.administrations.add(`${subject} ${ID}`);
  return tournament;
}
const invite = async () => (await service.invite(ID, 'alice')).code;
/** Makes the next `times` changes lose to another one, which `change` makes. */
function loseNext(times: number, change: Partial<StoredTournament> = {}): void {
  const replace = repository.replace.bind(repository);
  repository.replace = async (tournament, version, discarded) => {
    if (times-- > 0) repository.tournaments.set(ID, { ...stored(), ...change, version: stored().version + 1 });
    return replace(tournament, version, discarded);
  };
}

describe('inviting', () => {
  it('gives the creator a code once, for 7 days, and keeps only its hash', async () => {
    const before = seed();

    const { code, tournament } = await service.invite(ID, 'alice');

    expect(code).toMatch(new RegExp(`^${ID}\\.[\\w-]{43}$`));
    const invitation = { invitationId: expect.any(String), createdAt: '2026-12-16T20:00:00.000Z', expiresAt: '2026-12-23T20:00:00.000Z' };
    const secret = code.split('.')[1]!;
    expect(stored()).toEqual({ ...before, invitations: [{ ...invitation, codeHash: hashSecret(secret) }], version: 5 });
    expect(JSON.stringify(stored())).not.toContain(secret);
    expect(tournament.manage).toEqual({ administrators: [{ adminId: 'creator', name: 'Alice', isCreator: true, isYou: true }], invitations: [invitation] });
    expect(StoredTournamentSchema.parse(stored())).toEqual(stored());
  });

  it('starts from the time now, unless told otherwise', async () => {
    seed();
    const { tournament } = await new AdministratorService(repository).invite(ID, 'alice');
    expect(Math.abs(Date.parse(tournament.manage!.invitations![0]!.createdAt) - Date.now())).toBeLessThan(60_000);
  });

  it("is the creator's only, for a tournament that exists", async () => {
    seed([BEN]);

    expect(await status(service.invite(ID, 'ben'))).toBe(403);
    expect(await status(service.invite(ID, 'zoe'))).toBe(403);
    expect(await status(service.invite(tournamentId(2), 'alice'))).toBe(404);
    expect(await status(service.invite('nonsense', 'alice'))).toBe(404);
  });

  it('allows 5 unused at once, not counting those that have expired, which it clears', async () => {
    seed();
    for (let i = 0; i < 5; i++) await invite();
    expect(await status(service.invite(ID, 'alice'))).toBe(400);

    now += 7 * DAY - 1;
    expect(await status(service.invite(ID, 'alice'))).toBe(400);
    now += 1;
    await invite();
    expect(stored().invitations).toHaveLength(1);
  });

  it('allows 10 administrators, counting the creator and unused invitations', async () => {
    const helpers = Array.from({ length: 7 }, (_, n) => ({ adminId: `a${n}`, subject: `s${n}`, name: `N${n}` }));
    seed(helpers);
    await invite();
    const last = await invite();
    expect(await status(service.invite(ID, 'alice'))).toBe(400);

    await service.acceptInvitation(last, 'ben', 'Ben');
    expect(await status(service.invite(ID, 'alice'))).toBe(400);
    await service.removeAdministrator(ID, 'a0', 'alice');
    await invite();
  });

  it('is made again if something else changed meanwhile, such as a board, but not for ever', async () => {
    seed();
    loseNext(2, { name: 'Renamed' });
    await invite();
    expect(stored()).toMatchObject({ name: 'Renamed', version: 7, invitations: [{}] });

    loseNext(3);
    expect(await status(service.invite(ID, 'alice'))).toBe(409);
  });

  it('can be cancelled by the creator, after which it is no use', async () => {
    seed([BEN]);
    const code = await invite();
    await invite();
    const [first, second] = stored().invitations!;

    expect(await status(service.cancelInvitation(ID, first!.invitationId, 'ben'))).toBe(403);
    loseNext(1);
    const { manage } = await service.cancelInvitation(ID, first!.invitationId, 'alice');

    expect(manage!.invitations!.map(({ invitationId }) => invitationId)).toEqual([second!.invitationId]);
    expect(stored().invitations).toEqual([second]);
    expect(await status(service.cancelInvitation(ID, first!.invitationId, 'alice'))).toBe(404);
    expect(await status(service.checkInvitation(code, 'caz'))).toBe(404);
  });

  it('has none to cancel before any is made', async () => {
    seed();
    expect(await status(service.cancelInvitation(ID, 'i1', 'alice'))).toBe(404);
  });
});

describe('accepting', () => {
  it('names the tournament without using the invitation, then makes one person an administrator', async () => {
    vi.spyOn(logger, 'info');
    const before = seed([CAZ]);
    const other = await invite();
    const code = await invite();
    const [kept] = stored().invitations!;

    expect(await service.checkInvitation(code, 'ben')).toEqual({ tournamentId: ID, name: 'Friday Knockout', isAdministrator: false });
    expect(stored().version).toBe(6);
    const view = await service.acceptInvitation(code, 'ben', 'Ben');

    expect(stored()).toEqual({
      ...before,
      administrators: [CAZ, { adminId: expect.any(String), subject: 'ben', name: 'Ben' }],
      invitations: [kept],
      version: 7,
    });
    expect(await repository.findIdsByAdministrator('ben')).toEqual([ID]);
    expect(view).toMatchObject({ isCreator: false, creatorName: 'Alice', manage: { invitations: null } });
    expect(view.manage!.administrators.map(({ name, isCreator, isYou }) => [name, isCreator, isYou])).toEqual([
      ['Alice', true, false],
      ['Caz', false, false],
      ['Ben', false, true],
    ]);
    expect(JSON.stringify(vi.mocked(logger.info).mock.calls)).not.toContain(code.split('.')[1]);
    // Used up by Ben, but the other still works.
    expect(await status(service.checkInvitation(code, 'dan'))).toBe(404);
    expect(await status(service.acceptInvitation(code, 'dan', 'Dan'))).toBe(404);
    await service.acceptInvitation(other, 'dan', 'Dan');
  });

  it.each([
    ['the creator', 'alice'],
    ['an administrator', 'ben'],
  ])('changes nothing for %s, who runs it already: the invitation stays unused', async (_, subject) => {
    seed([BEN]);
    const code = await invite();
    const before = structuredClone(stored());

    expect(await service.checkInvitation(code, subject)).toMatchObject({ isAdministrator: true });
    expect((await service.acceptInvitation(code, subject, 'Again')).manage).not.toBeNull();
    expect(stored()).toEqual(before);
  });

  it('is a 404 for a code that has expired, was made up or is malformed, or whose tournament has gone', async () => {
    seed();
    expect(await status(service.checkInvitation(`${ID}.${'a'.repeat(43)}`, 'ben'))).toBe(404);
    const code = await invite();
    const reads = repository.finds.length;
    for (const malformed of ['', ID, code.slice(0, -1), `${code}a`, `x${code}`]) {
      expect(await status(service.checkInvitation(malformed, 'ben'))).toBe(404);
    }
    expect(repository.finds).toHaveLength(reads);
    expect(await status(service.checkInvitation(`${ID}.${'a'.repeat(43)}`, 'ben'))).toBe(404);

    now += 7 * DAY - 1;
    await service.checkInvitation(code, 'ben');
    now += 1;
    expect(await status(service.acceptInvitation(code, 'ben', 'Ben'))).toBe(404);
    now = START;
    await repository.delete(stored());
    expect(await status(service.checkInvitation(code, 'ben'))).toBe(404);
  });

  it('never puts the code in an error, as those are logged', async () => {
    seed();
    const secret = 'a'.repeat(43);
    expect((await rejection(service.checkInvitation(`${ID}.${secret}`, 'ben'))).message).not.toContain(secret);
    expect((await rejection(service.checkInvitation(`x.${secret}`, 'ben'))).message).not.toContain(secret);
  });

  it('gives way to someone who used it at the same moment', async () => {
    seed();
    const code = await invite();
    loseNext(1, { invitations: [], administrators: [CAZ] });

    expect(await status(service.acceptInvitation(code, 'ben', 'Ben'))).toBe(404);
    expect(stored().administrators).toEqual([CAZ]);
    expect(await repository.findIdsByAdministrator('ben')).toEqual([]);
  });

  it('goes ahead after a change that has nothing to do with it', async () => {
    seed();
    const code = await invite();
    loseNext(1);

    await service.acceptInvitation(code, 'ben', 'Ben');
    expect(stored().administrators).toHaveLength(1);
  });
});

describe('removing', () => {
  it('is for the creator, or an administrator leaving, and takes effect at once', async () => {
    seed([BEN, CAZ]);

    expect(await status(service.removeAdministrator(ID, CAZ.adminId, 'ben'))).toBe(403);
    expect(await status(service.removeAdministrator(ID, CAZ.adminId, 'zoe'))).toBe(403);
    loseNext(1);
    const byCreator = await service.removeAdministrator(ID, CAZ.adminId, 'alice');
    expect(byCreator.manage!.administrators.map(({ name }) => name)).toEqual(['Alice', 'Ben']);
    expect(await repository.findIdsByAdministrator('caz')).toEqual([]);
    expect(await service.removeAdministrator(ID, BEN.adminId, 'ben')).toMatchObject({ manage: null });

    expect(stored().administrators).toEqual([]);
    expect(await status(service.removeAdministrator(ID, BEN.adminId, 'ben'))).toBe(403);
    expect(await status(service.removeAdministrator(ID, BEN.adminId, 'alice'))).toBe(404);
  });

  it('never removes the creator, and finds nobody where there are none', async () => {
    seed();
    expect(await status(service.removeAdministrator(ID, 'creator', 'alice'))).toBe(403);
    expect(await status(service.removeAdministrator(ID, 'someone', 'alice'))).toBe(404);
  });
});

describe('an administrator', () => {
  const tournaments = () => new TournamentService(repository, (max) => max - 1, () => new Date(now));

  it('can do everything to a tournament but delete it (D51)', async () => {
    seed([BEN], undrawnTournament({ scoring: scoringOf(), startsAt: new Date(START).toISOString(), version: 1 }));
    const service = tournaments();
    const players = ['Ann', 'Bob', 'Cat', 'Eve'];

    await service.edit(ID, 'ben', { startsAt: new Date(START).toISOString(), players, expectedVersion: 1 });
    const drawn = await service.draw(ID, 'ben', { expectedVersion: 2 });
    expect(drawn).toMatchObject({ isCreator: false, boards: [{ board: 1 }, { board: 2 }] });
    await service.setBoardCount(ID, 'ben', { boardCount: 1, expectedVersion: 3 });
    await service.moveMatch(ID, '0', 'ben', { to: 'hold', expectedVersion: 4 });
    await service.recordResult(ID, '0', 'ben', { result: { top: 3, bottom: 0 }, expectedVersion: 5 });
    await service.renamePlayer(ID, '0', 'ben', { name: 'Anna', expectedVersion: 6 });
    const boards = new BoardService(repository, new FakeBoardRepository(repository), async () => {}, () => new Date(now));
    await boards.offerPairing(ID, '1', 'ben');
    await boards.unpair(ID, '1', 'ben');
    // Unpairing changes only the board's item, so it reads the tournament eventually consistently.
    repository.finds.length = 0;

    expect(await status(service.delete(ID, 'ben'))).toBe(403);
    expect(stored().administrators).toEqual([BEN]);
    expect(await status(service.draw(ID, 'zoe', { expectedVersion: 7 }))).toBe(403);
  });

  it('is forgotten with the tournament', async () => {
    seed([BEN]);
    await tournaments().delete(ID, 'alice');
    expect(await repository.findIdsByAdministrator('ben')).toEqual([]);
  });
});
