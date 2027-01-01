import { type GroupStage, MAX_GROUP_PLAYERS, MIN_GROUP_PLAYERS, planFor } from './group-setup';
import { runs } from './tournament-administrators';
import type { StoredTournament } from './tournament-bracket';
import { MAX_PLAYERS, MIN_PLAYERS } from './tournament-draw';

/*
 * Players registering for a tournament before its draw (spec: tournament-registration). Those confirmed, whether they
 * registered or were added by hand, are the tournament's `players`, which the draw is made from. Everyone who registered
 * is in `registrations`, in the order they did, which is the order of the reserve list. Pure.
 */

/**
 * - registered: has a place, and hasn't been confirmed.
 * - confirmed: has turned up, so their name is in `players` as well.
 * - reserve: waiting for a place.
 */
export type RegistrationState = 'registered' | 'confirmed' | 'reserve';

export interface Registration {
  /** What the API calls them by: their account's subject is never returned (D32). */
  registrationId: string;
  subject: string;
  /** In this tournament only: it may not be their profile's (D2). */
  name: string;
  state: RegistrationState;
}

/** A knockout's maximum, unless its director chooses another. One with groups always has its own. */
export const DEFAULT_MAX_PLAYERS = 32;
/** It's kept with the tournament, which has a size limit (D14). */
export const MAX_RESERVES = 100;

/** A tournament before its draw. */
export type UndrawnTournament = StoredTournament & { players: string[] };

export const isUndrawn = (tournament: StoredTournament): tournament is UndrawnTournament => tournament.players !== undefined;

export const registrationsOf = ({ registrations }: Pick<StoredTournament, 'registrations'>): Registration[] => registrations ?? [];

const inState = (tournament: StoredTournament, state: RegistrationState) =>
  registrationsOf(tournament).filter((registration) => registration.state === state);

export const reservesOf = (tournament: StoredTournament) => inState(tournament, 'reserve');

export function registrationFor(tournament: StoredTournament, subject: string): Registration | undefined {
  return registrationsOf(tournament).find((registration) => registration.subject === subject);
}

/** The most players. A knockout made before there was a maximum has the default, or as many as it has (D38). */
export function maxPlayersOf({ groupStage, maxPlayers, players }: UndrawnTournament): number {
  return groupStage?.maxPlayers ?? maxPlayers ?? Math.max(DEFAULT_MAX_PLAYERS, players.length);
}

/** The fewest and most that can be drawn, and so that its maximum can be. */
export function playerLimits({ groupStage }: Pick<StoredTournament, 'groupStage'>): { min: number; max: number } {
  return groupStage === undefined ? { min: MIN_PLAYERS, max: MAX_PLAYERS } : { min: MIN_GROUP_PLAYERS, max: MAX_GROUP_PLAYERS };
}

/** Everyone confirmed or registered has a place (D9). More may be taken than there are: see D12. */
export function placesTaken(tournament: UndrawnTournament): number {
  return tournament.players.length + inState(tournament, 'registered').length;
}

/** Whether anyone on any of the lists has this name, ignoring case (D2). */
export function hasName(tournament: UndrawnTournament, name: string): boolean {
  const same = name.toLowerCase();
  return [...tournament.players, ...registrationsOf(tournament).map((other) => other.name)].some((other) => other.toLowerCase() === same);
}

/**
 * A tournament after any change to who's in it or how many can be: the first reserves take any free places (D10), and its
 * count of players and boards follow.
 */
export function settle(changed: UndrawnTournament): UndrawnTournament {
  let free = maxPlayersOf(changed) - placesTaken(changed);
  const registrations = registrationsOf(changed).map((registration) =>
    registration.state === 'reserve' && free-- > 0 ? { ...registration, state: 'registered' as const } : registration,
  );
  const settled = { ...changed, ...(changed.registrations !== undefined && { registrations }) };
  const { groupStage, scoring } = settled;
  return {
    ...settled,
    playerCount: placesTaken(settled),
    ...(groupStage !== undefined && scoring !== undefined && { scoring: { ...scoring, boardCount: boardsFor(groupStage, settled.players.length) } }),
  };
}

/** Enough boards to pair for the groups the director chose, and for those there'd be now: a board paired early isn't lost (D15). */
function boardsFor(groupStage: GroupStage, players: number): number {
  return Math.max(groupStage.groupCount, planFor(players, groupStage).groupCount);
}

/** With someone new at the end: in a free place, or the last reserve (D9). Nobody is waiting if there's a free place. */
export function register(tournament: UndrawnTournament, entrant: Omit<Registration, 'state'>): UndrawnTournament {
  return settle({ ...tournament, registrations: [...registrationsOf(tournament), { ...entrant, state: 'reserve' }] });
}

/** Without someone who registered, whichever list they're on. */
export function takeOff(tournament: UndrawnTournament, { registrationId, state, name }: Registration): UndrawnTournament {
  const players = state === 'confirmed' ? tournament.players.filter((player) => player !== name) : tournament.players;
  return settle({ ...tournament, players, registrations: registrationsOf(tournament).filter((other) => other.registrationId !== registrationId) });
}

/** With no link to the account of someone who registered. If they're confirmed, their name stays (D37). */
export function forgetRegistrant(tournament: UndrawnTournament, registration: Registration): UndrawnTournament {
  return takeOff(tournament, { ...registration, state: 'registered' });
}

/** With these people confirmed, in the order they registered. Anyone confirmed already, or who has gone, is passed over (D18). */
export function confirm(tournament: UndrawnTournament, registrationIds: readonly string[]): UndrawnTournament {
  const arrived = registrationsOf(tournament).filter(
    ({ registrationId, state }) => state !== 'confirmed' && registrationIds.includes(registrationId),
  );
  return settle({
    ...tournament,
    players: [...tournament.players, ...arrived.map(({ name }) => name)],
    registrations: registrationsOf(tournament).map((other) => (arrived.includes(other) ? { ...other, state: 'confirmed' } : other)),
  });
}

/** With someone confirmed back on the registered list (D19). */
export function unconfirm(tournament: UndrawnTournament, registration: Registration): UndrawnTournament {
  return settle({
    ...tournament,
    players: tournament.players.filter((player) => player !== registration.name),
    registrations: registrationsOf(tournament).map((other) => (other === registration ? { ...other, state: 'registered' } : other)),
  });
}

/** Where someone who registered is: a reserve with their place in the list, from 1 (R7). */
export type OwnRegistration =
  | { state: 'registered' | 'confirmed'; name: string }
  | { state: 'reserve'; name: string; position: number; of: number };

export function ownRegistration(tournament: StoredTournament, subject: string): OwnRegistration | null {
  const own = registrationFor(tournament, subject);
  if (own === undefined) return null;
  const { name, state } = own;
  if (state !== 'reserve') return { state, name };
  const reserves = reservesOf(tournament);
  return { state, name, position: reserves.indexOf(own) + 1, of: reserves.length };
}

interface Listed {
  registrationId: string;
  name: string;
}

/** Who's in a tournament before its draw, as the caller sees it. */
export interface RegistrationView {
  isOpen: boolean;
  maxPlayers: number;
  placesTaken: number;
  /** Names of those registered and not confirmed, in the order they registered. Those confirmed are the tournament's players. */
  registered: string[];
  isReserveListFull: boolean;
  /** The caller's own, if they've registered. */
  yours: OwnRegistration | null;
  /** For whoever runs it: nobody else is shown the reserves (R7). Someone added by hand has no registration. */
  lists: { registered: Listed[]; confirmed: { registrationId: string | null; name: string }[]; reserves: Listed[] } | null;
}

/** Null once it's drawn. */
export function registrationView(tournament: StoredTournament, subject: string): RegistrationView | null {
  if (!isUndrawn(tournament)) return null;
  const registered = inState(tournament, 'registered').map(listed);
  const reserves = reservesOf(tournament).map(listed);
  const confirmed = inState(tournament, 'confirmed');
  return {
    isOpen: tournament.isRegistrationOpen === true,
    maxPlayers: maxPlayersOf(tournament),
    placesTaken: placesTaken(tournament),
    registered: registered.map(({ name }) => name),
    isReserveListFull: reserves.length >= MAX_RESERVES,
    yours: ownRegistration(tournament, subject),
    lists: runs(tournament, subject)
      ? {
          registered,
          confirmed: tournament.players.map((name) => ({ registrationId: confirmed.find((one) => one.name === name)?.registrationId ?? null, name })),
          reserves,
        }
      : null,
  };
}

const listed = ({ registrationId, name }: Registration): Listed => ({ registrationId, name });
