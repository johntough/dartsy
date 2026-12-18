import { badRequest, forbidden } from '@dartsy/shared/http';
import type { MatchState } from '@dartsy/shared/match-state';

/*
 * Who may do what to a match. Being signed in isn't enough: in a local match the second player is a placeholder
 * ("user2_subject"), so only the initiator, the user who created it, takes part. The caller's subject always comes
 * from their token.
 *
 * Unknown match: 404 (the service's job, as it loads the match). Not allowed: 403. Allowed caller, unacceptable
 * content: 400.
 */

/** Restore and score updates: only the initiator. */
export function requireInitiator(matchId: string, stored: MatchState, callerSubject: string): void {
  if (callerSubject !== stored.initiatorUserMatchState.subject) {
    throw forbidden(`Caller did not start match ${matchId}`);
  }
}

/**
 * A score update may not change which match it is, who is playing, or its starting score and length (the
 * plausibility rules in match-rules.ts are only meaningful against the match as configured). Not its mode either, but
 * LOCAL is the only one the schema accepts: compare gameMode here if another comes back.
 */
export function checkSameMatch(matchId: string, stored: MatchState, update: MatchState): void {
  if (
    update.matchId !== matchId ||
    update.initialStartingScore !== stored.initialStartingScore ||
    update.totalLegs !== stored.totalLegs ||
    update.initiatorUserMatchState.subject !== stored.initiatorUserMatchState.subject ||
    update.challengedUserMatchState.subject !== stored.challengedUserMatchState.subject
  ) {
    throw badRequest(`Update for match ${matchId} does not match the stored match or players`);
  }
}
