import { HttpError } from '@dartsy/shared/http';
import { beforeEach, describe, expect, it } from 'vitest';
import { AdministratorService } from '../src/administrator-service';
import { undrawnStage } from '../src/group-setup';
import {
  AddPlayersRequestSchema,
  ConfirmRequestSchema,
  RETRY_PAUSES_MS,
  RegisterRequestSchema,
  RegistrationService,
  RegistrationSettingsRequestSchema,
  RemoveAddedPlayerRequestSchema,
} from '../src/registration-service';
import { EditTournamentRequestSchema, TournamentService } from '../src/tournament';
import type { StoredTournament } from '../src/tournament-bracket';
import type { Registration } from '../src/tournament-registrations';
import { FakeTournamentRepository, scoringOf, storedTournament, tournamentId, undrawnTournament } from './fakes';

const ID = tournamentId(1);
const NOW = new Date('2026-12-01T12:00:00.000Z');
const BEN = { adminId: 'admin-ben', subject: 'ben', name: 'Ben' };
const names = (count: number, prefix = 'P') => Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);

let repository: FakeTournamentRepository;
let service: RegistrationService;
let tournaments: TournamentService;
let pauses: number[];

beforeEach(() => {
  repository = new FakeTournamentRepository();
  pauses = [];
  service = new RegistrationService(repository, async (mostMs) => void pauses.push(mostMs));
  tournaments = new TournamentService(repository, (max) => max - 1, () => NOW);
});

const stored = () => repository.tournaments.get(ID)!;
const statusOf = (request: Promise<unknown>) =>
  request.then(() => 'made', (error: unknown) => { if (error instanceof HttpError) return error.statusCode; throw error; });
/** Alice's, helped by Ben, with registration open for 4 players. */
function seed(change: Partial<StoredTournament> = {}): StoredTournament {
  const tournament = undrawnTournament({ players: [], maxPlayers: 4, isRegistrationOpen: true, administrators: [BEN], ...change });
  repository.store(tournament);
  return tournament;
}
const join = async (...who: string[]) => { for (const name of who) await service.register(ID, `s-${name}`, { name }); };
const idOf = (name: string) => stored().registrations!.find((one) => one.name === name)!.registrationId;
const states = () => (stored().registrations ?? []).map(({ name, state }: Registration) => `${name} ${state}`);
/** Makes the next `times` saves lose to another change. */
function loseNext(times: number, change: () => Partial<StoredTournament> = () => ({})): void {
  const replace = repository.replace.bind(repository);
  repository.replace = async (tournament, version, discarded) => {
    if (times-- > 0) repository.tournaments.set(ID, { ...stored(), ...change(), version: stored().version + 1 });
    return replace(tournament, version, discarded);
  };
}

describe('registering', () => {
  it('gives a place, notes whose it is, and shows them so', async () => {
    const before = seed();
    const view = await service.register(ID, 's-Ann', { name: 'Ann' });
    expect(view.registration).toMatchObject({ registered: ['Ann'], placesTaken: 1, yours: { state: 'registered', name: 'Ann' } });
    expect(stored()).toEqual({
      ...before, registrations: [{ registrationId: expect.stringMatching(/^[0-9a-f-]{36}$/), subject: 's-Ann', name: 'Ann', state: 'registered' }],
      playerCount: 1, sameSince: 1, version: 2,
    });
    expect([...repository.registrants]).toEqual([`s-Ann ${ID}`]);
  });

  it('changes nothing for someone who has already, under any name, open or not (D3)', async () => {
    seed();
    await join('Ann');
    const before = stored();
    await service.register(ID, 's-Ann', { name: 'Annie' });
    repository.tournaments.set(ID, { ...before, isRegistrationOpen: false });
    expect((await service.register(ID, 's-Ann', { name: 'Ann' })).registration!.yours).toEqual({ state: 'registered', name: 'Ann' });
    expect(stored().version).toBe(before.version);
  });

  it("is a 409 for someone else's name, a 400 when closed or drawn, and a 404 for no tournament", async () => {
    seed({ players: ['Zoe'] });
    expect(await statusOf(service.register(ID, 's', { name: 'zoe' }))).toBe(409);
    expect(await statusOf(service.register(tournamentId(9), 's', { name: 'Ann' }))).toBe(404);
    for (const isRegistrationOpen of [false, undefined]) {
      repository.tournaments.set(ID, { ...stored(), isRegistrationOpen });
      expect(await statusOf(service.register(ID, 's', { name: 'Ann' }))).toBe(400);
    }
    repository.tournaments.set(ID, storedTournament());
    expect(await statusOf(service.register(ID, 's', { name: 'New' }))).toBe(400);
  });

  it('takes 100 reserves and no more (D14)', async () => {
    const waiting = (count: number): Registration[] => names(count, 'R').map((name) => ({ registrationId: name, subject: name, name, state: 'reserve' }));
    seed({ players: names(4), registrations: waiting(99) });
    await join('Ann');
    expect(states().at(-1)).toBe('Ann reserve');
    expect(await statusOf(service.register(ID, 's', { name: 'Bob' }))).toBe(400);
  });

  it('is made again when others get in first, each time on the tournament as it is then, but not for ever', async () => {
    seed({ maxPlayers: 4, players: names(3) });
    // Someone else gets the last place.
    loseNext(1, () => ({ registrations: [{ registrationId: 'x', subject: 'x', name: 'Xan', state: 'registered' }] }));
    await join('Ann');
    expect(states()).toEqual(['Xan registered', 'Ann reserve']);
    expect(pauses).toEqual([0, 50]);

    pauses = [];
    loseNext(RETRY_PAUSES_MS.length - 1);
    await join('Bob');
    loseNext(RETRY_PAUSES_MS.length);
    expect(await statusOf(service.register(ID, 's', { name: 'Cat' }))).toBe(409);
    expect(pauses).toEqual([...RETRY_PAUSES_MS, ...RETRY_PAUSES_MS]);
  });

  it("doesn't make a director's edit or draw stale, though it's after they looked (D34)", async () => {
    const edit = (expectedVersion: number) =>
      tournaments.edit(ID, 'alice', EditTournamentRequestSchema.parse({ startsAt: '2026-12-02T19:00:00.000Z', maxPlayers: 6, expectedVersion }));
    seed({ players: names(4), version: 3 });
    await join('Ann', 'Bob');
    expect(stored()).toMatchObject({ version: 5, sameSince: 3 });
    for (const version of [2, 6]) expect(await statusOf(edit(version))).toBe(409);
    await edit(3);
    expect(stored()).toMatchObject({ startsAt: '2026-12-02T19:00:00.000Z', maxPlayers: 6, version: 6 });
    expect(stored()).not.toHaveProperty('sameSince');
    expect(states()).toEqual(['Ann registered', 'Bob registered']);
    expect(await statusOf(edit(5))).toBe(409);

    await service.withdraw(ID, 's-Ann');
    await new AdministratorService(repository).invite(ID, 'alice');
    await tournaments.draw(ID, 'alice', { expectedVersion: 6 });
    expect(stored().lines).toHaveLength(4);
  });

  it('is counted by an edit or a draw that it gets in just before', async () => {
    seed({ players: names(4), maxPlayers: 8 });
    const late = () => ({ sameSince: 1, registrations: [{ registrationId: 'x', subject: 'x', name: 'Xan', state: 'registered' as const }] });
    loseNext(1, late);
    await tournaments.edit(ID, 'alice', { startsAt: '2026-12-02T19:00:00.000Z', expectedVersion: 1 });
    expect(stored()).toMatchObject({ version: 3, playerCount: 5 });
    loseNext(1, () => ({ sameSince: 3 }));
    await tournaments.draw(ID, 'alice', { expectedVersion: 3 });
    expect(stored()).toMatchObject({ status: 'inProgress', playerCount: 4 });
  });
});

describe('withdrawing', () => {
  it('takes the caller off either list, and the first reserve gets the place', async () => {
    seed();
    await join('Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay');
    const view = await service.withdraw(ID, 's-Ann');
    expect(view.registration!.yours).toBeNull();
    await service.withdraw(ID, 's-Fay');
    expect(states()).toEqual(['Bob registered', 'Cat registered', 'Dan registered', 'Eve registered']);
    expect(repository.registrants.has(`s-Ann ${ID}`)).toBe(false);
    expect(stored()).toMatchObject({ sameSince: 1 });
    await join('Ann');
    expect(states().at(-1)).toBe('Ann reserve');
  });

  it("changes nothing for someone who isn't on one, and is a 400 once confirmed (D5)", async () => {
    seed();
    await join('Ann');
    await service.confirm(ID, 'alice', { registrationIds: [idOf('Ann')] });
    const { version } = stored();
    await service.withdraw(ID, 'nobody');
    expect(await statusOf(service.withdraw(ID, 's-Ann'))).toBe(400);
    repository.tournaments.set(ID, storedTournament({ version, registrations: stored().registrations! }));
    await service.withdraw(ID, 's-Ann');
    expect(stored().version).toBe(version);
  });
});

describe("the director's lists", () => {
  it('confirm one or many, by any administrator, leaving out whoever has gone (D18)', async () => {
    seed({ maxPlayers: 5 });
    await join('Ann', 'Bob', 'Cat');
    const gone = idOf('Cat');
    await service.withdraw(ID, 's-Cat');
    // A note is only for someone joining or leaving: with one, a save costs double.
    repository.removeRegistration = repository.addRegistration = async () => expect.unreachable();
    const view = await service.confirm(ID, 'ben', { registrationIds: [idOf('Bob'), gone, idOf('Ann')] });
    expect(view.players).toEqual(['Ann', 'Bob']);
    expect(stored()).not.toHaveProperty('sameSince');
    const { version } = stored();
    await service.confirm(ID, 'ben', { registrationIds: [idOf('Bob'), gone] });
    expect(stored().version).toBe(version);
  });

  it('confirm reserves and walk-ins up to the maximum, all or none (D12)', async () => {
    seed();
    await join('Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay');
    await service.confirm(ID, 'alice', { registrationIds: [idOf('Eve')] });
    await service.addPlayers(ID, 'alice', { names: ['Walt'] });
    expect(states()).toEqual(['Ann registered', 'Bob registered', 'Cat registered', 'Dan registered', 'Eve confirmed', 'Fay reserve']);
    expect(await statusOf(service.confirm(ID, 'alice', { registrationIds: ['Ann', 'Bob', 'Cat'].map(idOf) }))).toBe(400);
    expect(await statusOf(service.addPlayers(ID, 'alice', { names: ['X', 'Y', 'Z'] }))).toBe(400);
    expect(stored().players).toEqual(['Eve', 'Walt']);
    await service.confirm(ID, 'alice', { registrationIds: ['Ann', 'Bob'].map(idOf) });
    expect(stored().players).toEqual(['Eve', 'Walt', 'Ann', 'Bob']);
    expect(await statusOf(service.addPlayers(ID, 'alice', { names: ['X'] }))).toBe(400);
  });

  it('put a confirmed player back, and change nothing for one who is not (D19)', async () => {
    seed();
    await join('Ann');
    await service.confirm(ID, 'alice', { registrationIds: [idOf('Ann')] });
    expect((await service.unconfirm(ID, idOf('Ann'), 'ben')).players).toEqual([]);
    const { version } = stored();
    await service.unconfirm(ID, idOf('Ann'), 'ben');
    expect(stored().version).toBe(version);
    expect(await statusOf(service.unconfirm(ID, 'nope', 'ben'))).toBe(404);
  });

  it('take off anyone who registered, whose place goes to the first reserve, and who can come back (D20)', async () => {
    seed();
    await join('Ann', 'Bob', 'Cat', 'Dan', 'Eve');
    await service.confirm(ID, 'alice', { registrationIds: [idOf('Ann')] });
    await service.remove(ID, idOf('Ann'), 'ben');
    expect(stored().players).toEqual([]);
    expect(states()).toEqual(['Bob registered', 'Cat registered', 'Dan registered', 'Eve registered']);
    expect(repository.registrants.has(`s-Ann ${ID}`)).toBe(false);
    expect(await statusOf(service.remove(ID, 'nope', 'alice'))).toBe(404);
    await join('Ann');
    expect(states().at(-1)).toBe('Ann reserve');
  });

  it('take off someone added by hand by their name, and only them (D21)', async () => {
    seed({ players: ['Yan', 'Zoe'] });
    await join('Ann', 'Bob', 'Cat');
    await service.confirm(ID, 'alice', { registrationIds: [idOf('Ann')] });
    await service.removeAdded(ID, 'ben', { name: 'Zoe' });
    expect(stored().players).toEqual(['Yan', 'Ann']);
    expect(states()).toEqual(['Ann confirmed', 'Bob registered', 'Cat registered']);
    for (const name of ['Zoe', 'Ann', 'Bob']) expect(await statusOf(service.removeAdded(ID, 'ben', { name }))).toBe(404);
    await join('Dan');
    await service.removeAdded(ID, 'ben', { name: 'Yan' });
    expect(states().at(-1)).toBe('Dan registered');
  });

  it("refuse to add a name that's on any of them", async () => {
    seed({ players: ['Zoe'] });
    await join('Ann');
    for (const name of ['zoe', 'ann']) expect(await statusOf(service.addPlayers(ID, 'alice', { names: ['New', name] }))).toBe(409);
    expect(stored().players).toEqual(['Zoe']);
  });

  it('are for whoever runs it, before the draw', async () => {
    seed();
    await join('Ann');
    const id = idOf('Ann');
    const all = (subject: string) => [
      service.confirm(ID, subject, { registrationIds: [id] }),
      service.unconfirm(ID, id, subject),
      service.remove(ID, id, subject),
      service.addPlayers(ID, subject, { names: ['New'] }),
      service.removeAdded(ID, subject, { name: 'New' }),
      service.setSettings(ID, subject, { isOpen: true, maxPlayers: 8 }),
    ];
    for (const change of all('s-Ann')) expect(await statusOf(change)).toBe(403);
    repository.tournaments.set(ID, storedTournament());
    for (const change of all('alice')) expect(await statusOf(change)).toBe(400);
  });
});

describe('the settings', () => {
  const set = (isOpen: boolean, maxPlayers: number) => service.setSettings(ID, 'ben', { isOpen, maxPlayers });

  it('open and close registration, leaving those on the lists (D24)', async () => {
    seed({ isRegistrationOpen: undefined });
    await set(true, 4);
    await join('Ann');
    expect((await set(false, 4)).registration).toMatchObject({ isOpen: false, registered: ['Ann'] });
  });

  it('raise the maximum, and reserves move up; or lower it to the places taken and no further (D13)', async () => {
    seed();
    await join(...names(7));
    await set(true, 6);
    expect(states().slice(3)).toEqual(['P4 registered', 'P5 registered', 'P6 registered', 'P7 reserve']);
    expect(await statusOf(set(true, 5))).toBe(400);
    await set(true, 10);
    await set(true, 7);
    expect(stored().maxPlayers).toBe(7);
  });

  it('can change while more places are taken than there are, as long as the maximum is no lower', async () => {
    seed();
    await join('Ann', 'Bob', 'Cat', 'Dan');
    await service.addPlayers(ID, 'alice', { names: ['X', 'Y'] });
    await set(false, 4);
    await set(false, 5);
    expect(await statusOf(set(false, 4))).toBe(400);
  });

  it('keep to 4 to 512 players, or 8 to 48 in groups, whose boards follow', async () => {
    seed();
    for (const [maxPlayers, result] of [[3, 400], [4, 'made'], [512, 'made'], [513, 400]] as const) expect(await statusOf(set(true, maxPlayers))).toBe(result);
    const groupStage = undrawnStage({ maxPlayers: 24, groupCount: 4, advancing: 2, bestOf: 3 });
    seed({ maxPlayers: undefined, groupStage, scoring: scoringOf({ boardCount: 4 }) });
    for (const [maxPlayers, result] of [[7, 400], [8, 'made'], [48, 'made'], [49, 400]] as const) expect(await statusOf(set(true, maxPlayers))).toBe(result);
    expect(stored()).toMatchObject({ groupStage: { maxPlayers: 48, groupCount: 4 }, scoring: { boardCount: 8 } });
    expect(stored().maxPlayers).toBeUndefined();
  });
});

describe('what someone has registered for (D8)', () => {
  it('is each tournament not drawn yet, and a note of any other is cleared', async () => {
    seed({ maxPlayers: 4, players: names(4) });
    await join('Ann', 'Bob');
    repository.store(storedTournament({ tournamentId: tournamentId(2) }));
    // Withdrawn on another device just now: its note has gone or is about to.
    repository.store(undrawnTournament({ tournamentId: tournamentId(3) }));
    for (const n of [2, 3, 4]) repository.registrants.add(`s-Bob ${tournamentId(n)}`);

    expect(await service.listOwn('s-Bob')).toEqual([{ tournamentId: ID, state: 'reserve', name: 'Bob', position: 2, of: 2 }]);
    expect(await repository.findIdsByRegistrant('s-Bob')).toEqual([ID, tournamentId(3)]);
    expect(repository.finds.every(({ consistent }) => consistent)).toBe(true);
    expect(await service.listOwn('nobody')).toEqual([]);
  });
});

it('asks for names and registrations that could be', () => {
  const id = crypto.randomUUID();
  const accepts = (schema: { safeParse(body: unknown): { success: boolean } }, ...bodies: unknown[]) => bodies.map((body) => schema.safeParse(body).success);
  expect(RegisterRequestSchema.parse({ name: ' Ann ' })).toEqual({ name: 'Ann' });
  expect(accepts(RegisterRequestSchema, {}, { name: 'bye' }, { name: 'x'.repeat(25) })).toEqual([false, false, false]);
  expect(accepts(ConfirmRequestSchema, { registrationIds: [id] }, { registrationIds: [] }, { registrationIds: ['x'] })).toEqual([true, false, false]);
  expect(accepts(ConfirmRequestSchema, { registrationIds: Array(512).fill(id) }, { registrationIds: Array(513).fill(id) })).toEqual([true, false]);
  expect(accepts(AddPlayersRequestSchema, { names: ['Ann'] }, { names: [] }, { names: ['Ann', 'ann'] })).toEqual([true, false, false]);
  expect(accepts(RemoveAddedPlayerRequestSchema, { name: 'Ann' }, {})).toEqual([true, false]);
  expect(accepts(RegistrationSettingsRequestSchema, { isOpen: true, maxPlayers: 8 }, { isOpen: true, maxPlayers: 8.5 }, { maxPlayers: 8 })).toEqual([true, false, false]);
});
