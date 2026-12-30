import { z } from "@/lib/zod";

/*
 * Who runs a league or a tournament, and the links that invite others to (spec: leagues, D41-D44; group-tournaments,
 * D51-D58). Both services answer with the same shapes and keep the same limits.
 */

/** Counting the creator, and unused invitations. */
export const MAX_ADMINISTRATORS = 10;
export const MAX_INVITATIONS = 5;

export const AdministratorSchema = z.object({ adminId: z.string(), name: z.string(), isCreator: z.boolean(), isYou: z.boolean() });

export type Administrator = z.infer<typeof AdministratorSchema>;

export const InvitationSchema = z.object({ invitationId: z.string(), createdAt: z.string(), expiresAt: z.string() });

/** An unused invitation. Its code was only ever shown when it was made. */
export type Invitation = z.infer<typeof InvitationSchema>;

/** Those that can still be used: an expired one stays in the list until another is made. */
export function usableInvitations(invitations: readonly Invitation[], now: Date): Invitation[] {
  return invitations.filter(({ expiresAt }) => Date.parse(expiresAt) > now.getTime());
}

/** "Expires in 3 days", counting part of a day as one. */
export function expiryText({ expiresAt }: Invitation, now: Date): string {
  const days = Math.ceil((Date.parse(expiresAt) - now.getTime()) / (24 * 60 * 60 * 1000));
  return days <= 1 ? "Expires within a day" : `Expires in ${days} days`;
}

/** Why no one else can be invited, or null if they can. `invitations` are the usable ones. */
export function inviteProblem(what: "league" | "tournament", administrators: number, invitations: number): string | null {
  if (invitations >= MAX_INVITATIONS) return `You have ${MAX_INVITATIONS} unused invitations, the most there can be. Cancel one to make another.`;
  if (administrators + invitations >= MAX_ADMINISTRATORS) {
    return `A ${what} can have ${MAX_ADMINISTRATORS} administrators, counting unused invitations.`;
  }
  return null;
}
