import { badRequest, conflict, notFound } from '@dartsy/shared/http';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { logger } from './config';
import {
  PlayerNameSchema,
  PlayersSchema,
  type TournamentRepository,
  afterRegistering,
  loadTournament,
  nextVersion,
  requireAdministrator,
  requireRoom,
  requireUndrawn,
  viewFor,
} from './tournament';
import type { StoredTournament } from './tournament-bracket';
import { MAX_PLAYERS } from './tournament-draw';
import { NO_NOTIFIER, type RegistrationNotifier } from './registration-emails';
import {
  MAX_RESERVES,
  type OwnRegistration,
  type Registration,
  type UndrawnTournament,
  confirm,
  hasName,
  isUndrawn,
  ownRegistration,
  playerLimits,
  register,
  registrationFor,
  registrationsOf,
  reservesOf,
  settle,
  takeOff,
  unconfirm,
} from './tournament-registrations';
import type { TournamentView } from './tournament-view';

/*
 * Players registering for a tournament, and its administrators confirming who has turned up (spec: tournament-registration).
 * Many may register at once, so none of these names the version it's changing: one that loses to another change is made
 * again on the tournament as it is then, which is also what stops two people getting the last place (D10, D33).
 */

/** POST /tournaments/{tournamentId}/registration. */
export const RegisterRequestSchema = z.object({ name: PlayerNameSchema });

/** POST /tournaments/{tournamentId}/registrations/confirm. */
export const ConfirmRequestSchema = z.object({ registrationIds: z.array(z.uuid()).min(1).max(MAX_PLAYERS) });

/** POST /tournaments/{tournamentId}/players. */
export const AddPlayersRequestSchema = z.object({ names: PlayersSchema.min(1) });

/** POST /tournaments/{tournamentId}/players/remove: someone added by hand, who has only a name. */
export const RemoveAddedPlayerRequestSchema = z.object({ name: PlayerNameSchema });

/** PUT /tournaments/{tournamentId}/registration-settings. */
export const RegistrationSettingsRequestSchema = z.object({ isOpen: z.boolean(), maxPlayers: z.number().int() });

/** A tournament the caller has registered for, before its draw (D8). */
export type OwnTournament = { tournamentId: string } & OwnRegistration;

/**
 * The longest wait before each try. API Gateway lets through a burst of 20 people registering, and one of those writing at
 * once always gets through.
 */
export const RETRY_PAUSES_MS = [0, 50, 100, 200, 200, 400, 400, 400, 400, 400];

/** What to store, and whose note goes with it: see TournamentRepository.addRegistration. */
interface Change {
  tournament: StoredTournament;
  added?: string;
  removed?: string;
}

type Tournaments = Pick<
  TournamentRepository,
  'find' | 'boards' | 'replace' | 'addRegistration' | 'removeRegistration' | 'findIdsByRegistrant' | 'forgetRegistration'
>;

export class RegistrationService {
  constructor(
    private readonly repository: Tournaments,
    /** Waits for up to this long, at random, so that changes that collided don't collide again. */
    private readonly pause: (mostMs: number) => Promise<void>,
    /** Emails whoever a change affects (D26). */
    private readonly notifier: RegistrationNotifier = NO_NOTIFIER,
  ) {}

  /**
   * Gives the caller a place, or puts them last on the reserve list (D9). Nothing changes if they've registered already
   * (D3). A 409 if the name is someone else's here (D2); a 400 if they can't register at all.
   */
  async register(tournamentId: string, subject: string, { name }: z.infer<typeof RegisterRequestSchema>): Promise<TournamentView> {
    const view = await this.change(tournamentId, subject, (stored) => {
      const tournament = requireUndrawn(stored);
      if (registrationFor(tournament, subject) !== undefined) return undefined;
      if (tournament.isRegistrationOpen !== true) throw badRequest(`Players can't register for tournament ${tournamentId}`);
      if (hasName(tournament, name)) throw conflict(`Another player in tournament ${tournamentId} has that name`);
      // Nobody waits while there's a place, so they'd be waiting too.
      if (reservesOf(tournament).length >= MAX_RESERVES) {
        throw badRequest(`Tournament ${tournamentId}'s reserve list is full`);
      }
      const registered = register(tournament, { registrationId: randomUUID(), subject, name });
      return { tournament: afterRegistering(registered), added: subject };
    });
    logger.info(`A player registered for tournament ${tournamentId}`, { event: 'tournament_registered', tournamentId });
    return view;
  }

  /** Takes the caller off the registered or reserve list (D4). Nothing changes if they're on neither. */
  async withdraw(tournamentId: string, subject: string): Promise<TournamentView> {
    return this.change(tournamentId, subject, (tournament) => {
      const own = registrationFor(tournament, subject);
      if (own === undefined || !isUndrawn(tournament)) return undefined;
      if (own.state === 'confirmed') throw badRequest(`Only who runs tournament ${tournamentId} can take off a confirmed player`);
      return { tournament: afterRegistering(takeOff(tournament, own)), removed: subject };
    });
  }

  /**
   * Confirms that players have turned up (D17): any who registered, and reserves ahead of their turn (D12). All of them, or
   * none if it's too many; whoever has withdrawn meanwhile is left out (D18).
   */
  async confirm(tournamentId: string, subject: string, { registrationIds }: z.infer<typeof ConfirmRequestSchema>): Promise<TournamentView> {
    return this.changeAsAdministrator(tournamentId, subject, (tournament) => {
      const confirmed = confirm(tournament, registrationIds);
      if (confirmed.players.length === tournament.players.length) return undefined;
      return { tournament: requireRoom(tournament, confirmed) };
    });
  }

  /** Puts a confirmed player back on the registered list (D19). Nothing changes if they aren't confirmed. */
  async unconfirm(tournamentId: string, registrationId: string, subject: string): Promise<TournamentView> {
    return this.changeAsAdministrator(tournamentId, subject, (tournament) => {
      const registration = findRegistration(tournament, registrationId);
      return registration.state === 'confirmed' ? { tournament: unconfirm(tournament, registration) } : undefined;
    });
  }

  /** Takes someone who registered off whichever list they're on (D20). */
  async remove(tournamentId: string, registrationId: string, subject: string): Promise<TournamentView> {
    return this.changeAsAdministrator(tournamentId, subject, (tournament) => {
      const registration = findRegistration(tournament, registrationId);
      return { tournament: takeOff(tournament, registration), removed: registration.subject };
    });
  }

  /** Adds players by hand, already confirmed (D21): all of them, or none. A 409 if a name is someone else's here. */
  async addPlayers(tournamentId: string, subject: string, { names }: z.infer<typeof AddPlayersRequestSchema>): Promise<TournamentView> {
    return this.changeAsAdministrator(tournamentId, subject, (tournament) => {
      if (names.some((name) => hasName(tournament, name))) throw conflict(`Another player in tournament ${tournamentId} has that name`);
      return { tournament: requireRoom(tournament, settle({ ...tournament, players: [...tournament.players, ...names] })) };
    });
  }

  /** Takes off someone added by hand. A 404 for someone who registered: that's `remove`, as they have an account to tell. */
  async removeAdded(tournamentId: string, subject: string, { name }: z.infer<typeof RemoveAddedPlayerRequestSchema>): Promise<TournamentView> {
    return this.changeAsAdministrator(tournamentId, subject, (tournament) => {
      const players = tournament.players.filter((player) => player !== name);
      if (players.length === tournament.players.length || registrationsOf(tournament).some((other) => other.name === name)) {
        throw notFound(`Nobody was added to tournament ${tournamentId} by that name`);
      }
      return { tournament: settle({ ...tournament, players }) };
    });
  }

  /** Whether players can register (D24), and how many can play (D13). */
  async setSettings(
    tournamentId: string,
    subject: string,
    { isOpen, maxPlayers }: z.infer<typeof RegistrationSettingsRequestSchema>,
  ): Promise<TournamentView> {
    return this.changeAsAdministrator(tournamentId, subject, (tournament) => {
      const { groupStage } = tournament;
      const { min, max } = playerLimits(tournament);
      if (maxPlayers < min || maxPlayers > max) throw badRequest(`Tournament ${tournamentId} can't have ${maxPlayers} players`);
      const maximum = groupStage === undefined ? { maxPlayers } : { groupStage: { ...groupStage, maxPlayers } };
      return { tournament: settle(requireRoom(tournament, { ...tournament, ...maximum, isRegistrationOpen: isOpen })) };
    });
  }

  /** Every tournament the caller has registered for that hasn't been drawn (D8). */
  async listOwn(subject: string): Promise<OwnTournament[]> {
    const ids = await this.repository.findIdsByRegistrant(subject);
    const own = await Promise.all(ids.map((tournamentId) => this.findOwn(tournamentId, subject)));
    return own.filter((one) => one !== undefined);
  }

  private async findOwn(tournamentId: string, subject: string): Promise<OwnTournament | undefined> {
    const tournament = await this.repository.find(tournamentId, true);
    const own = tournament && ownRegistration(tournament, subject);
    if (own) return { tournamentId, ...own };
    // Drawn or deleted, which leaves the note behind (D35). Anything else took it off already, or is about to put it back.
    if (tournament === undefined || !isUndrawn(tournament)) await this.repository.forgetRegistration(tournamentId, subject);
    return undefined;
  }

  /** A change to the lists by someone who runs the tournament, which makes an edit or a draw from before it stale. */
  private changeAsAdministrator(
    tournamentId: string,
    subject: string,
    decide: (tournament: UndrawnTournament) => Change | undefined,
  ): Promise<TournamentView> {
    return this.change(tournamentId, subject, (stored) => {
      requireAdministrator(stored, subject);
      const change = decide(requireUndrawn(stored));
      return change && { ...change, tournament: nextVersion(change.tournament) };
    });
  }

  /** Makes a change to the tournament as it is now, again if someone else's gets in first. Undefined: there's none to make. */
  private async change(
    tournamentId: string,
    subject: string,
    decide: (tournament: StoredTournament) => Change | undefined,
  ): Promise<TournamentView> {
    for (const mostMs of RETRY_PAUSES_MS) {
      await this.pause(mostMs);
      const stored = await loadTournament(this.repository, tournamentId, true);
      const change = decide(stored);
      if (change === undefined) return viewFor(this.repository, stored, subject);
      if (await this.save(change, stored.version)) {
        await this.notifier.changed(stored, change.tournament, subject);
        return viewFor(this.repository, change.tournament, subject);
      }
    }
    throw conflict(`Tournament ${tournamentId} kept changing`);
  }

  private save({ tournament, added, removed }: Change, version: number): Promise<boolean> {
    if (added !== undefined) return this.repository.addRegistration(tournament, version, added);
    if (removed !== undefined) return this.repository.removeRegistration(tournament, version, removed);
    return this.repository.replace(tournament, version);
  }
}

function findRegistration(tournament: UndrawnTournament, registrationId: string): Registration {
  const registration = registrationsOf(tournament).find((other) => other.registrationId === registrationId);
  if (registration === undefined) throw notFound(`No registration ${registrationId} for tournament ${tournament.tournamentId}`);
  return registration;
}
