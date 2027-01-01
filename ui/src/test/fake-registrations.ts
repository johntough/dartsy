import {
  confirm,
  hasName,
  maxPlayersOf,
  MAX_RESERVES,
  type Registration as StoredRegistration,
  register,
  registrationFor,
  registrationsOf,
  reservesOf,
  registrationView,
  settle,
  takeOff,
  unconfirm,
  type UndrawnTournament,
} from "../../../tournament-service/src/tournament-registrations";
import type { Tournament } from "@/lib/tournament";
import type { FakeTournament } from "@/test/fake-tournaments";

/*
 * Who's in the fake match-engine's tournaments before their draw (spec: tournament-registration), with tournament-service's
 * own rules for places and reserves. The contract test checks the real responses.
 */

export type FakeRegistration = StoredRegistration;

/** Someone who registered, for a test to seed. */
export const registrant = (name: string, state: FakeRegistration["state"] = "registered"): FakeRegistration => ({
  registrationId: `r-${name.toLowerCase()}`,
  subject: `sub-${name.toLowerCase()}`,
  name,
  state,
});

/** What the rules read of a tournament, as tournament-service would have stored it. */
function stored({ creatorSubject, others = [], players, registrations, isRegistrationOpen, maxPlayers, groupStage, scoring }: FakeTournament): UndrawnTournament {
  const known = { creatorSubject, administrators: others, players, registrations, isRegistrationOpen, maxPlayers, groupStage, scoring };
  return Object.fromEntries(Object.entries(known).filter(([, value]) => value !== undefined)) as unknown as UndrawnTournament;
}

function keep(tournament: FakeTournament, { players, registrations, scoring }: UndrawnTournament): void {
  Object.assign(tournament, { players }, registrations && { registrations }, scoring && { scoring });
}

/** After a change to who's in it or how many can be: reserves move up, and the boards follow. */
export function settlePlayers(tournament: FakeTournament): void {
  keep(tournament, settle(stored(tournament)));
}

/** As the caller sees it. Null once it's drawn. */
export function registrationOf(tournament: FakeTournament, caller: string): Tournament["registration"] {
  return tournament.players === undefined ? null : registrationView(stored(tournament), caller);
}

/** The player's own: POST and DELETE .../registration. Neither changes the version. A status for what's refused. */
export function changeOwn(tournament: FakeTournament, method: string, caller: string, name: string): true | number {
  if (tournament.players === undefined) return 400;
  const now = stored(tournament);
  const own = registrationFor(now, caller);
  if (method === "DELETE") {
    if (own?.state === "confirmed") return 400;
    if (own !== undefined) keep(tournament, takeOff(now, own));
    return true;
  }
  if (own !== undefined) return true;
  if (tournament.isRegistrationOpen !== true || reservesOf(now).length >= MAX_RESERVES) return 400;
  if (hasName(now, name)) return 409;
  keep(tournament, register(now, { registrationId: `r-${caller}`, subject: caller, name }));
  return true;
}

/**
 * The routes that change who's in it before the draw. False for one that isn't such a route; a status for what
 * tournament-service refuses.
 */
export function changePlayers(tournament: FakeTournament, method: string, [, , list, id, action]: readonly string[], body: unknown): boolean | number {
  const isOurs = list === "registrations" || list === "registration-settings" || (method === "POST" && list === "players");
  if (!isOurs) return false;
  if (tournament.players === undefined) return 400;
  const now = stored(tournament);
  const requireRoom = (changed: UndrawnTournament) => {
    if (changed.players.length > maxPlayersOf(now)) return 400;
    keep(tournament, changed);
    return true;
  };
  if (list === "registration-settings") {
    const { isOpen, maxPlayers } = body as { isOpen: boolean; maxPlayers: number };
    Object.assign(tournament, { isRegistrationOpen: isOpen }, tournament.groupStage ? { groupStage: { ...tournament.groupStage, maxPlayers } } : { maxPlayers });
    settlePlayers(tournament);
    return true;
  }
  if (list === "players") {
    const { names = [], name } = body as { names?: string[]; name?: string };
    const taken = [...now.players, ...registrationsOf(now).map((other) => other.name)].map((other) => other.toLowerCase());
    if (id === undefined) {
      if (names.some((one) => taken.includes(one.toLowerCase()))) return 409;
      return requireRoom(settle({ ...now, players: [...now.players, ...names] }));
    }
    if (!now.players.includes(name!) || registrationsOf(now).some((other) => other.name === name)) return 404;
    return requireRoom(settle({ ...now, players: now.players.filter((player) => player !== name) }));
  }
  if (id === "confirm") return requireRoom(confirm(now, (body as { registrationIds: string[] }).registrationIds));
  const registration = registrationsOf(now).find(({ registrationId }) => registrationId === id);
  if (registration === undefined) return 404;
  return requireRoom(action === "unconfirm" ? unconfirm(now, registration) : takeOff(now, registration));
}
