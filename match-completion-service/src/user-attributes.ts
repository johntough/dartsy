/**
 * Every attribute of the user item this function reads or writes (user-repository.ts).
 *
 * The function's IAM policy (infra/lib/match-completion-stack.ts) allows GetItem and UpdateItem on exactly these,
 * and takes the list from here, so a new attribute can't be used in code without the policy allowing it. Kept free
 * of imports, as infra loads it.
 */
export const USER_ATTRIBUTES = ['idpSubject', 'lifetimeStats', 'version', 'lastAppliedMatchId'] as const;
