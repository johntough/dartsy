import { describe, expect, it } from 'vitest';
import { undrawnStage } from '../src/group-setup';
import { StoredTournamentSchema } from '../src/tournament';
import type { StoredTournament } from '../src/tournament-bracket';
import {
  MAX_RESERVES,
  type Registration,
  type UndrawnTournament,
  confirm,
  forgetRegistrant,
  hasName,
  maxPlayersOf,
  ownRegistration,
  placesTaken,
  playerLimits,
  register,
  registrationView,
  registrationsOf,
  reservesOf,
  settle,
  takeOff,
  unconfirm,
} from '../src/tournament-registrations';
import { toView } from '../src/tournament-view';
import { scoringOf, storedTournament, undrawnTournament } from './fakes';
import { seededRng } from './seeded-rng';

const entrant = (name: string, state: Registration['state'] = 'registered'): Registration => ({
  registrationId: `r-${name}`, subject: `s-${name}`, name, state,
});
const undrawn = (change: Partial<StoredTournament> = {}) => undrawnTournament({ players: [], maxPlayers: 4, ...change }) as UndrawnTournament;
const join = (tournament: UndrawnTournament, ...names: string[]) =>
  names.reduce((joined, name) => register(joined, { registrationId: `r-${name}`, subject: `s-${name}`, name }), tournament);
const find = (tournament: StoredTournament, name: string) => registrationsOf(tournament).find((one) => one.name === name)!;
const states = (tournament: StoredTournament) => registrationsOf(tournament).map(({ name, state }) => `${name} ${state}`);
const groups = (maxPlayers: number, groupCount: 2 | 4 | 8, change: Partial<StoredTournament> = {}) =>
  undrawnTournament({
    players: [], groupStage: undrawnStage({ maxPlayers, groupCount, advancing: 2, bestOf: 3 }), scoring: scoringOf({ boardCount: groupCount }), ...change,
  }) as UndrawnTournament;
const names = (count: number) => Array.from({ length: count }, (_, i) => `P${i + 1}`);

describe('places', () => {
  it("go to those who register until they're all taken, then it's the reserve list, in order (D9)", () => {
    const full = join(undrawn({ players: ['Zoe'] }), 'Ann', 'Bob', 'Cat', 'Dan', 'Eve');
    expect(states(full)).toEqual(['Ann registered', 'Bob registered', 'Cat registered', 'Dan reserve', 'Eve reserve']);
    expect(placesTaken(full)).toBe(4);
    expect(full.playerCount).toBe(4);
    expect(reservesOf(full).map(({ name }) => name)).toEqual(['Dan', 'Eve']);
  });

  it('go to the first reserve when one comes free, and nobody else moves (D10)', () => {
    const full = join(undrawn(), 'Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay');
    const left = takeOff(full, find(full, 'Bob'));
    expect(states(left)).toEqual(['Ann registered', 'Cat registered', 'Dan registered', 'Eve registered', 'Fay reserve']);
    expect(states(takeOff(full, find(full, 'Eve')))).toEqual(['Ann registered', 'Bob registered', 'Cat registered', 'Dan registered', 'Fay reserve']);
  });

  it('come free when a confirmed player is taken off, whose name goes too', () => {
    const full = join(undrawn(), 'Ann', 'Bob', 'Cat', 'Dan', 'Eve');
    const confirmed = confirm(full, ['r-Ann', 'r-Bob']);
    const left = takeOff(confirmed, find(confirmed, 'Ann'));
    expect(left.players).toEqual(['Bob']);
    expect(states(left)).toEqual(['Bob confirmed', 'Cat registered', 'Dan registered', 'Eve registered']);
  });

  it('let several move up at once when there are more of them', () => {
    const full = join(undrawn(), ...names(8));
    expect(states(settle({ ...full, maxPlayers: 6 })).slice(3)).toEqual(['P4 registered', 'P5 registered', 'P6 registered', 'P7 reserve', 'P8 reserve']);
  });

  it("aren't given to a reserve while more are taken than there are (D12)", () => {
    const full = join(undrawn(), 'Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay');
    const withWalkIns = settle({ ...full, players: ['Yan', 'Zoe'] });
    expect(withWalkIns.playerCount).toBe(6);
    const one = takeOff(withWalkIns, find(withWalkIns, 'Ann'));
    const two = takeOff(one, find(one, 'Bob'));
    expect(states(two)).toEqual(['Cat registered', 'Dan registered', 'Eve reserve', 'Fay reserve']);
    expect(states(takeOff(two, find(two, 'Cat')))).toEqual(['Dan registered', 'Eve registered', 'Fay reserve']);
  });

  it('are as many as the maximum: its own, the default, or as many as an older knockout has', () => {
    expect(maxPlayersOf(undrawn({ maxPlayers: 10 }))).toBe(10);
    expect(maxPlayersOf(undrawn({ maxPlayers: undefined, players: names(31) }))).toBe(32);
    expect(maxPlayersOf(undrawn({ maxPlayers: undefined, players: names(33) }))).toBe(33);
    expect(maxPlayersOf(groups(24, 4))).toBe(24);
    expect(playerLimits({})).toEqual({ min: 4, max: 512 });
    expect(playerLimits(groups(24, 4))).toEqual({ min: 8, max: 48 });
  });

  it('leave a tournament nobody has registered for without a list', () => {
    expect(settle(undrawn({ players: ['Ann'] }))).toEqual(undrawn({ players: ['Ann'] }));
  });
});

describe('confirming', () => {
  it('adds those who have turned up to the players, in the order they registered, and keeps their places', () => {
    const full = join(undrawn({ players: ['Zoe'] }), 'Ann', 'Bob', 'Cat', 'Dan');
    const confirmed = confirm(full, ['r-Cat', 'r-Ann', 'r-gone']);
    expect(confirmed.players).toEqual(['Zoe', 'Ann', 'Cat']);
    expect(states(confirmed)).toEqual(['Ann confirmed', 'Bob registered', 'Cat confirmed', 'Dan reserve']);
    expect(confirm(confirmed, ['r-Ann'])).toEqual(confirmed);
  });

  it('takes a reserve ahead of those before them (D12)', () => {
    const confirmed = confirm(join(undrawn(), ...names(6)), ['r-P6']);
    expect(confirmed.players).toEqual(['P6']);
    expect(states(confirmed).slice(3)).toEqual(['P4 registered', 'P5 reserve', 'P6 confirmed']);
    expect(confirmed.playerCount).toBe(5);
  });

  it('can be undone, back to registered (D19)', () => {
    const both = confirm(join(undrawn(), 'Ann', 'Bob'), ['r-Ann', 'r-Bob']);
    const undone = unconfirm(both, find(both, 'Ann'));
    expect(undone.players).toEqual(['Bob']);
    expect(states(undone)).toEqual(['Ann registered', 'Bob confirmed']);
  });
});

it("forgets an account, keeping a confirmed player's name and giving up anyone else's place (D37)", () => {
  const full = confirm(join(undrawn(), 'Ann', 'Bob', 'Cat', 'Dan', 'Eve'), ['r-Ann']);
  const withoutAnn = forgetRegistrant(full, find(full, 'Ann'));
  expect(withoutAnn.players).toEqual(['Ann']);
  expect(states(withoutAnn)).toEqual(['Bob registered', 'Cat registered', 'Dan registered', 'Eve reserve']);
  expect(states(forgetRegistrant(full, find(full, 'Bob')))).toEqual(['Ann confirmed', 'Cat registered', 'Dan registered', 'Eve registered']);
});

it('knows every name on any list, ignoring case (D2)', () => {
  const full = join(undrawn({ players: ['Zoe'] }), 'Ann', 'Bob', 'Cat', 'Dan');
  expect(['ZOE', 'ann', 'dAn', 'Eve'].map((name) => hasName(full, name))).toEqual([true, true, true, false]);
});

describe('boards to pair (D15)', () => {
  const boards = (tournament: UndrawnTournament) => settle(tournament).scoring!.boardCount;

  it('are enough for the groups chosen, and never fewer when there are only players for fewer', () => {
    expect(boards(groups(24, 4))).toBe(4);
    expect(boards(groups(24, 4, { players: names(9) }))).toBe(4);
  });

  it('are more when there are players for more', () => {
    expect(boards(groups(24, 2, { players: names(9) }))).toBe(2);
    expect(boards(groups(24, 2, { players: names(17) }))).toBe(4);
    expect(boards(groups(40, 4))).toBe(8);
  });

  it('are left alone in a knockout, scored on boards or not', () => {
    expect(boards(undrawn({ scoring: scoringOf({ boardCount: 3 }) }))).toBe(3);
    expect(settle(undrawn())).not.toHaveProperty('scoring');
    expect(settle(groups(24, 4, { scoring: undefined })).scoring).toBeUndefined();
  });
});

describe('what a caller is shown', () => {
  const tournament = confirm(
    join(undrawn({ players: ['Zoe'], isRegistrationOpen: true }), 'Ann', 'Bob', 'Cat', 'Dan', 'Eve'),
    ['r-Ann'],
  );
  const shown = { isOpen: true, maxPlayers: 4, placesTaken: 4, registered: ['Bob', 'Cat'], isReserveListFull: false };

  it('is the places and the registered names, and not who is in reserve', () => {
    expect(registrationView(tournament, 'zed')).toEqual({ ...shown, yours: null, lists: null });
    const view = JSON.stringify(toView(tournament, 'zed'));
    expect(view).not.toContain('Dan');
    expect(view).not.toContain('s-Bob');
    expect(view).not.toContain('r-Bob');
  });

  it('is their own state, and a reserve is told their place (R7)', () => {
    expect(registrationView(tournament, 's-Ann')!.yours).toEqual({ state: 'confirmed', name: 'Ann' });
    expect(registrationView(tournament, 's-Bob')!.yours).toEqual({ state: 'registered', name: 'Bob' });
    expect(registrationView(tournament, 's-Eve')).toEqual({ ...shown, yours: { state: 'reserve', name: 'Eve', position: 2, of: 2 }, lists: null });
    expect(ownRegistration(tournament, 's-Dan')).toMatchObject({ position: 1, of: 2 });
  });

  it('is every list for whoever runs it, with no account', () => {
    expect(registrationView(tournament, 'alice')!.lists).toEqual({
      registered: [{ registrationId: 'r-Bob', name: 'Bob' }, { registrationId: 'r-Cat', name: 'Cat' }],
      confirmed: [{ registrationId: null, name: 'Zoe' }, { registrationId: 'r-Ann', name: 'Ann' }],
      reserves: [{ registrationId: 'r-Dan', name: 'Dan' }, { registrationId: 'r-Eve', name: 'Eve' }],
    });
  });

  it('is closed unless it was opened, full at 100 reserves, and nothing once drawn', () => {
    expect(registrationView(undrawn(), 'zed')).toMatchObject({ isOpen: false, registered: [], yours: null });
    const waiting = (count: number) => registrationView(undrawn({ registrations: names(count).map((name) => entrant(name, 'reserve')) }), 'zed');
    expect([MAX_RESERVES - 1, MAX_RESERVES].map((count) => waiting(count)!.isReserveListFull)).toEqual([false, true]);
    expect(registrationView(storedTournament(), 'alice')).toBeNull();
  });

  it('is the groups there would be now, until the draw (D15)', () => {
    const split = (tournament: StoredTournament) => toView(tournament, 'zed').groupStage;
    expect(split(groups(24, 4))).toMatchObject({ groupCount: 4, advancing: 2 });
    expect(split(groups(24, 4, { players: names(9) }))).toMatchObject({ groupCount: 2, advancing: 2 });
  });
});

it('is stored and read whole, and nothing else in its place', () => {
  const tournament = { ...join(undrawn({ isRegistrationOpen: true }), 'Ann'), sameSince: 1 };
  expect(StoredTournamentSchema.parse(tournament)).toEqual(tournament);
  expect(StoredTournamentSchema.safeParse({ ...tournament, registrations: [{ ...entrant('Ann'), state: 'lost' }] }).success).toBe(false);
});

it('never skips a reserve, leaves a place free while one waits, or has anyone on two lists, whatever happens', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const rng = seededRng(seed);
    let tournament = undrawn({ maxPlayers: 4 + rng(6) });
    for (let step = 0; step < 60; step++) {
      const before = tournament;
      const all = registrationsOf(tournament);
      const one = all[rng(all.length || 1)];
      const action = rng(7);
      if (action <= 2 || one === undefined) tournament = join(tournament, `N${step}`);
      else if (action === 3) tournament = takeOff(tournament, one);
      else if (action === 4 && tournament.players.length < maxPlayersOf(tournament)) tournament = confirm(tournament, [one.registrationId]);
      else if (action === 5 && one.state === 'confirmed') tournament = unconfirm(tournament, one);
      else if (action === 6) tournament = settle({ ...tournament, maxPlayers: Math.max(placesTaken(tournament), 4 + rng(9)) });

      const at = `seed ${seed}, step ${step}`;
      const after = registrationsOf(tournament);
      const confirmed = after.filter(({ state }) => state === 'confirmed').map(({ name }) => name);
      expect(confirmed.toSorted(), at).toEqual(tournament.players.toSorted());
      expect(new Set(after.map(({ subject }) => subject)).size, at).toBe(after.length);
      const reserves = reservesOf(tournament);
      expect(reserves.length === 0 || placesTaken(tournament) >= maxPlayersOf(tournament), at).toBe(true);
      // Whoever still waits was behind everyone who moved up by themselves.
      const waited = reservesOf(before).map(({ registrationId }) => registrationId);
      const moved = after.filter(({ registrationId, state }) => state === 'registered' && waited.includes(registrationId));
      const still = reserves.map(({ registrationId }) => waited.indexOf(registrationId)).filter((place) => place >= 0);
      for (const { registrationId } of moved) expect(still.every((place) => place > waited.indexOf(registrationId)), at).toBe(true);
      expect(tournament.playerCount, at).toBe(placesTaken(tournament));
    }
  }
});
