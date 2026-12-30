import { hashSecret, newSecret } from '@dartsy/shared/secrets';
import { isSecret } from './board-access';
import type { StoredTournament } from './tournament-bracket';

/*
 * Who runs a tournament (spec: group-tournaments, D51-D58): its creator, and the administrators they've invited, who can
 * do everything but invite or remove administrators and delete it. An invitation's code is "<tournamentId>.<secret>": the
 * first part finds the tournament, and the secret is checked against the hash kept there. Only the hash is stored, and the
 * code is never logged.
 */

/** Someone the creator invited. The creator isn't one of these: they're the tournament's creatorSubject. */
export interface TournamentAdministrator {
  /** What the API calls them by: their account's subject is never returned (D57). */
  adminId: string;
  subject: string;
  name: string;
}

/** An unused invitation. Taken off when it's used or cancelled; an expired one may stay until the next is made. */
export interface TournamentInvitation {
  invitationId: string;
  codeHash: string;
  createdAt: string;
  expiresAt: string;
}

/** Counting the creator, and unused invitations. */
export const MAX_ADMINISTRATORS = 10;
/** Unused at once. */
export const MAX_INVITATIONS = 5;
/** How long an invitation lasts (D52). */
export const INVITATION_MS = 7 * 24 * 60 * 60 * 1000;

/** The creator's adminId. The others' are UUIDs. */
export const CREATOR_ADMIN_ID = 'creator';

/** Who runs a tournament, for someone who does. */
export interface ManageView {
  /** The creator first, then the others in the order they accepted. */
  administrators: { adminId: string; name: string; isCreator: boolean; isYou: boolean }[];
  /** Null for anyone but the creator. Never with a code: that's only given out when one is made. */
  invitations: { invitationId: string; createdAt: string; expiresAt: string }[] | null;
}

type Run = Pick<StoredTournament, 'creatorSubject' | 'creatorName' | 'administrators' | 'invitations'>;

/** None is stored until the first is invited. */
export const administratorsOf = ({ administrators }: Pick<Run, 'administrators'>) => administrators ?? [];
export const invitationsOf = ({ invitations }: Pick<Run, 'invitations'>) => invitations ?? [];

/** The administrator an account is, if the creator invited it. */
export function administratorFor(tournament: Pick<Run, 'administrators'>, subject: string): TournamentAdministrator | undefined {
  return administratorsOf(tournament).find((administrator) => administrator.subject === subject);
}

/** Whether an account runs a tournament: its creator, or an administrator (D51). */
export function runs(tournament: Run, subject: string): boolean {
  return tournament.creatorSubject === subject || administratorFor(tournament, subject) !== undefined;
}

/** Null for anyone who doesn't run it (D57). */
export function manageView(tournament: Run, subject: string): ManageView | null {
  if (!runs(tournament, subject)) return null;
  const { creatorSubject, creatorName } = tournament;
  const isCreator = creatorSubject === subject;
  return {
    administrators: [
      { adminId: CREATOR_ADMIN_ID, name: creatorName, isCreator: true, isYou: isCreator },
      ...administratorsOf(tournament).map((other) => ({ adminId: other.adminId, name: other.name, isCreator: false, isYou: other.subject === subject })),
    ],
    invitations: isCreator
      ? invitationsOf(tournament).map(({ invitationId, createdAt, expiresAt }) => ({ invitationId, createdAt, expiresAt }))
      : null,
  };
}

const SECRET_BYTES = 32;

/** A new invitation's code, and the hash that's kept of it. */
export function newInvitationCode(tournamentId: string): { code: string; codeHash: string } {
  const secret = newSecret(SECRET_BYTES);
  return { code: `${tournamentId}.${secret}`, codeHash: hashSecret(secret) };
}

// The length of 32 bytes in base64url.
const CODE = /^([0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})\.([\w-]{43})$/;

/** Undefined if it can't be a code: refused without a read. */
export function parseInvitationCode(code: string): { tournamentId: string; secret: string } | undefined {
  const match = CODE.exec(code);
  return match === null ? undefined : { tournamentId: match[1]!, secret: match[2]! };
}

export const isUnexpired = ({ expiresAt }: TournamentInvitation, now: Date) => Date.parse(expiresAt) > now.getTime();

/** The invitation a code's secret is for, if it can still be used. */
export function usableInvitation(tournament: Pick<Run, 'invitations'>, secret: string, now: Date): TournamentInvitation | undefined {
  return invitationsOf(tournament).find((invitation) => isSecret(secret, invitation.codeHash) && isUnexpired(invitation, now));
}
