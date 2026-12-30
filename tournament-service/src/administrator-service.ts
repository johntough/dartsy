import { badRequest, forbidden, notFound } from '@dartsy/shared/http';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { logger } from './config';
import { type TournamentRepository, loadTournament, requireAdministrator, requireCreator, untilSaved, viewFor } from './tournament';
import {
  CREATOR_ADMIN_ID,
  INVITATION_MS,
  MAX_ADMINISTRATORS,
  MAX_INVITATIONS,
  administratorsOf,
  invitationsOf,
  isUnexpired,
  newInvitationCode,
  parseInvitationCode,
  runs,
  usableInvitation,
} from './tournament-administrators';
import type { StoredTournament } from './tournament-bracket';
import type { TournamentView } from './tournament-view';

/*
 * Inviting, accepting and removing a tournament's administrators (spec: group-tournaments, D51-D58), as leagues have them.
 * None of these is based on anything the caller saw of the tournament, so none names the version it's changing: one that
 * loses to another change, such as a board's, is made again.
 */

/** POST /tournament-invitations/check and /accept. In the body, so that it's in no access log. */
export const InvitationRequestSchema = z.object({ code: z.string() });

/** What an invitation is to, before it's accepted (D53). */
export interface InvitedTo {
  tournamentId: string;
  name: string;
  /** They run it already, so there's nothing to accept. */
  isAdministrator: boolean;
}

export class AdministratorService {
  constructor(
    private readonly repository: Pick<TournamentRepository, 'find' | 'boards' | 'replace' | 'addAdministrator' | 'removeAdministrator'>,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** Makes an invitation (D52). The code is returned this once, and only its hash is stored. The creator only. */
  async invite(tournamentId: string, subject: string): Promise<{ code: string; tournament: TournamentView }> {
    return untilSaved(`Tournament ${tournamentId}`, async () => {
      const tournament = await this.loadAsCreator(tournamentId, subject);
      const now = this.clock();
      const unused = invitationsOf(tournament).filter((invitation) => isUnexpired(invitation, now));
      if (unused.length >= MAX_INVITATIONS) throw badRequest(`Tournament ${tournamentId} has ${MAX_INVITATIONS} unused invitations`);
      // With the creator. Counting the unused ones means that accepting one never has to be refused for there being too many.
      if (1 + administratorsOf(tournament).length + unused.length >= MAX_ADMINISTRATORS) {
        throw badRequest(`Tournament ${tournamentId} can have ${MAX_ADMINISTRATORS} administrators`);
      }
      const { code, codeHash } = newInvitationCode(tournamentId);
      const expiresAt = new Date(now.getTime() + INVITATION_MS).toISOString();
      const invitation = { invitationId: randomUUID(), codeHash, createdAt: now.toISOString(), expiresAt };
      const updated = changed(tournament, { invitations: [...unused, invitation] });
      if (!(await this.repository.replace(updated, tournament.version))) return undefined;
      return { code, tournament: await viewFor(this.repository, updated, subject) };
    });
  }

  /** Cancels an unused invitation. The creator only. */
  async cancelInvitation(tournamentId: string, invitationId: string, subject: string): Promise<TournamentView> {
    return untilSaved(`Tournament ${tournamentId}`, async () => {
      const tournament = await this.loadAsCreator(tournamentId, subject);
      const invitations = invitationsOf(tournament);
      const left = invitations.filter((other) => other.invitationId !== invitationId);
      if (left.length === invitations.length) throw notFound(`No invitation ${invitationId} to tournament ${tournamentId}`);
      const updated = changed(tournament, { invitations: left });
      const isSaved = await this.repository.replace(updated, tournament.version);
      return isSaved ? viewFor(this.repository, updated, subject) : undefined;
    });
  }

  /** The tournament a code is an invitation to, without using it (D53). */
  async checkInvitation(code: string, subject: string): Promise<InvitedTo> {
    const { tournament } = await this.loadInvited(code, subject);
    return { tournamentId: tournament.tournamentId, name: tournament.name, isAdministrator: runs(tournament, subject) };
  }

  /**
   * Makes the caller an administrator, using the invitation up. Saving the tournament from the version that still had it
   * means only one person can. Someone who already runs it, as after a resend of this, gets it with nothing changed.
   */
  async acceptInvitation(code: string, subject: string, name: string): Promise<TournamentView> {
    return untilSaved('An invitation', async () => {
      const { tournament, invitation } = await this.loadInvited(code, subject);
      if (invitation === undefined) return viewFor(this.repository, tournament, subject);
      const { tournamentId } = tournament;
      const updated = changed(tournament, {
        administrators: [...administratorsOf(tournament), { adminId: randomUUID(), subject, name }],
        invitations: invitationsOf(tournament).filter((other) => other !== invitation),
      });
      if (!(await this.repository.addAdministrator(updated, tournament.version, subject))) return undefined;
      logger.info(`Tournament ${tournamentId} has a new administrator`, { event: 'tournament_administrator_added', tournamentId });
      return viewFor(this.repository, updated, subject);
    });
  }

  /** The creator removes an administrator, or one leaves (D54). Returns the tournament as the caller now sees it. */
  async removeAdministrator(tournamentId: string, adminId: string, subject: string): Promise<TournamentView> {
    return untilSaved(`Tournament ${tournamentId}`, async () => {
      const tournament = await loadTournament(this.repository, tournamentId, true);
      requireAdministrator(tournament, subject);
      if (adminId === CREATOR_ADMIN_ID) throw forbidden("A tournament's creator can't leave it");
      const administrators = administratorsOf(tournament);
      const administrator = administrators.find((other) => other.adminId === adminId);
      if (administrator === undefined) throw notFound(`No administrator ${adminId} of tournament ${tournamentId}`);
      if (administrator.subject !== subject) requireCreator(tournament, subject);
      const updated = changed(tournament, { administrators: administrators.filter((other) => other !== administrator) });
      if (!(await this.repository.removeAdministrator(updated, tournament.version, administrator.subject))) return undefined;
      logger.info(`Tournament ${tournamentId} has one administrator fewer`, { event: 'tournament_administrator_removed', tournamentId });
      return viewFor(this.repository, updated, subject);
    });
  }

  /**
   * An invitation's tournament, with the invitation unless the caller runs it already. A code that's used, cancelled,
   * expired or made up is the same 404. The code is never in an error, as those are logged.
   */
  private async loadInvited(code: string, subject: string) {
    const parsed = parseInvitationCode(code);
    if (parsed === undefined) throw notFound('No such invitation');
    const tournament = await loadTournament(this.repository, parsed.tournamentId, true);
    if (runs(tournament, subject)) return { tournament, invitation: undefined };
    const invitation = usableInvitation(tournament, parsed.secret, this.clock());
    if (invitation === undefined) {
      throw notFound(`An invitation to tournament ${parsed.tournamentId} has been used, cancelled or has expired`);
    }
    return { tournament, invitation };
  }

  private async loadAsCreator(tournamentId: string, subject: string): Promise<StoredTournament> {
    const tournament = await loadTournament(this.repository, tournamentId, true);
    requireCreator(tournament, subject);
    return tournament;
  }
}

/** Who runs it is no part of the bracket or the boards, so there's nothing else to bring up to date. */
function changed(tournament: StoredTournament, change: Pick<StoredTournament, 'administrators' | 'invitations'>): StoredTournament {
  return { ...tournament, ...change, version: tournament.version + 1 };
}
