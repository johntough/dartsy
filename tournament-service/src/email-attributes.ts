/**
 * Every attribute of a user that the email function reads. Its IAM policy (infra/lib/tournament-service-stack.ts) allows
 * exactly these and takes the list from here. No imports: infra/ imports this file directly.
 */
export const EMAIL_ATTRIBUTES = ['idpSubject', 'email', 'tournamentEmails'] as const;
