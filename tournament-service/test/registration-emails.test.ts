import { beforeEach, describe, expect, it } from 'vitest';
import { type RegistrationEmail, NO_NOTIFIER, RegistrationEmailSchema, emailsFor } from '../src/registration-emails';
import { RegistrationService } from '../src/registration-service';
import { EditTournamentRequestSchema, TournamentService } from '../src/tournament';
import type { Registration, RegistrationState } from '../src/tournament-registrations';
import { FakeTournamentRepository, tournamentId, undrawnTournament } from './fakes';

/* Who is emailed when they register, get a place from the reserve list, or are taken off (spec: tournament-registration, D26). */

const ID = tournamentId(1);
const person = (name: string, state: RegistrationState): Registration => ({ registrationId: `r-${name}`, subject: `s-${name}`, name, state });
const cup = (...registrations: Registration[]) => undrawnTournament({ registrations });
const brief = (emails: RegistrationEmail[]) => emails.map(({ kind, name, position }) => `${name} ${kind}${position === undefined ? '' : ` ${position}`}`);

describe('emailsFor', () => {
  it('says which tournament, where and when, and whose account it is, never an address', () => {
    const after = cup(person('Ann', 'registered'));
    const [email] = emailsFor(cup(), after, 's-Ann');
    expect(email).toEqual({
      kind: 'registered', subject: 's-Ann', name: 'Ann', tournamentId: ID, tournamentName: after.name, venueName: after.venueName, startsAt: after.startsAt,
    });
    expect(RegistrationEmailSchema.parse(JSON.parse(JSON.stringify(email)))).toEqual(email);
    expect(emailsFor(undrawnTournament({}), after, 's-Ann')).toEqual([email]);
  });

  it.each<[string, Registration[], Registration[], string[]]>([
    ['joining the reserves, with the place in the list', [person('Ann', 'reserve')], [person('Ann', 'reserve'), person('Bob', 'reserve')], ['Bob reserve 2']],
    ['getting a place from it', [person('Ann', 'reserve'), person('Bob', 'reserve')], [person('Ann', 'registered'), person('Bob', 'reserve')], ['Ann place']],
    ['being taken off, whichever list', [person('Ann', 'registered'), person('Bob', 'reserve'), person('Cat', 'confirmed')], [], ['Ann removed', 'Bob removed', 'Cat removed']],
    ['being confirmed: nobody', [person('Ann', 'registered'), person('Bob', 'reserve')], [person('Ann', 'confirmed'), person('Bob', 'confirmed')], []],
    ['going back to registered: nobody', [person('Ann', 'confirmed')], [person('Ann', 'registered')], []],
    ['no change: nobody', [person('Ann', 'registered'), person('Bob', 'reserve')], [person('Ann', 'registered'), person('Bob', 'reserve')], []],
  ])('on %s', (_, before, after, told) => {
    expect(brief(emailsFor(cup(...before), cup(...after), 'alice'))).toEqual(told);
  });

  it("doesn't tell someone that they took themselves off", () => {
    expect(brief(emailsFor(cup(person('Ann', 'registered'), person('Bob', 'reserve')), cup(person('Bob', 'registered')), 's-Ann'))).toEqual(['Bob place']);
  });
});

describe('each change that is saved', () => {
  let repository: FakeTournamentRepository;
  let told: string[];
  let registrations: RegistrationService;
  let tournaments: TournamentService;

  beforeEach(() => {
    repository = new FakeTournamentRepository();
    told = [];
    const notifier = { changed: async (...change: Parameters<typeof emailsFor>) => void told.push(...brief(emailsFor(...change))) };
    registrations = new RegistrationService(repository, async () => {}, notifier);
    tournaments = new TournamentService(repository, () => 0, () => new Date('2026-12-01T12:00:00.000Z'), undefined, notifier);
    repository.store(undrawnTournament({ players: [], maxPlayers: 4, isRegistrationOpen: true }));
  });

  const join = async (...names: string[]) => { for (const name of names) await registrations.register(ID, `s-${name}`, { name }); };
  const stored = () => repository.tournaments.get(ID)!;
  const idOf = (name: string) => stored().registrations!.find((one) => one.name === name)!.registrationId;
  const fill = async () => { await join('Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay'); told = []; };

  it('tells each player who registers, once', async () => {
    await join('Ann', 'Ann', 'Bob', 'Cat', 'Dan', 'Eve');
    expect(told).toEqual(['Ann registered', 'Bob registered', 'Cat registered', 'Dan registered', 'Eve reserve 1']);
  });

  it('tells the reserve who takes the place of someone who withdrew or was taken off', async () => {
    await fill();
    await registrations.withdraw(ID, 's-Ann');
    expect(told.splice(0)).toEqual(['Eve place']);
    await registrations.remove(ID, idOf('Bob'), 'alice');
    expect(told).toEqual(['Fay place', 'Bob removed']);
  });

  it('tells those who get a place when the maximum goes up, in the settings or an edit', async () => {
    await fill();
    await registrations.setSettings(ID, 'alice', { isOpen: true, maxPlayers: 5 });
    expect(told.splice(0)).toEqual(['Eve place']);
    const { name, venueName, startsAt, version: expectedVersion } = stored();
    await tournaments.edit(ID, 'alice', EditTournamentRequestSchema.parse({ name, venueName, startsAt, maxPlayers: 6, expectedVersion }));
    expect(told).toEqual(['Fay place']);
  });

  it("tells the reserve who takes a deleted account's place, and nobody of an account that's gone", async () => {
    await fill();
    await tournaments.forgetPlayer('s-Ann');
    expect(told).toEqual(['Eve place']);
  });

  it("says nothing of a change that wasn't saved, and once of one made again", async () => {
    await fill();
    const save = repository.removeRegistration.bind(repository);
    let lost = false;
    repository.removeRegistration = async (...args) => {
      if (lost) return save(...args);
      lost = true;
      return false;
    };
    await tournaments.forgetPlayer('s-Ann');
    expect(told.splice(0)).toEqual(['Eve place']);
    lost = false;
    await registrations.withdraw(ID, 's-Bob');
    expect(told).toEqual(['Fay place']);
  });

  it("says nothing of an edit that couldn't be saved", async () => {
    await fill();
    repository.replace = async () => false;
    const { name, venueName, startsAt, version: expectedVersion } = stored();
    await expect(tournaments.edit(ID, 'alice', EditTournamentRequestSchema.parse({ name, venueName, startsAt, maxPlayers: 8, expectedVersion }))).rejects.toThrow();
    expect(told).toEqual([]);
  });

  it('needs nobody to tell', async () => {
    await expect(NO_NOTIFIER.changed(stored(), stored(), 'alice')).resolves.toBeUndefined();
  });
});
