import { logger } from './config';
import type { MatchState, UserMatchState } from './match-state';

/**
 * A user's lifetime stats, stored as the "lifetimeStats" map on the user item.
 *
 * Only this function writes it. match-engine reads it for GET /user/me and /user/me/lifetimeStats, treating a missing
 * field as 0, so a renamed field here reads as 0 there; its profile edits write only name and location, so they can't
 * erase stats.
 */
export interface LifetimeStats {
  gamesPlayed: number;
  gamesWon: number;
  highestCheckout: number;
  bestLeg: number;
  oneHundredPlusScores: number;
  oneHundredFortyPlusScores: number;
  oneHundredEightyScores: number;
  numberOfDartsThrown: number;
  totalScore: number;
  /** Scored, and darts thrown, in the first three visits of every leg: the first 9 average. 0 for matches before it. */
  firstNineScore: number;
  firstNineDartsThrown: number;
  /** Darts thrown at a double, and the ones that won a leg: the checkout %. 0 for matches before it. */
  dartsAtDouble: number;
  doublesHit: number;
}

export const EMPTY_LIFETIME_STATS: Readonly<LifetimeStats> = Object.freeze({
  gamesPlayed: 0,
  gamesWon: 0,
  highestCheckout: 0,
  bestLeg: 0,
  oneHundredPlusScores: 0,
  oneHundredFortyPlusScores: 0,
  oneHundredEightyScores: 0,
  numberOfDartsThrown: 0,
  totalScore: 0,
  firstNineScore: 0,
  firstNineDartsThrown: 0,
  dartsAtDouble: 0,
  doublesHit: 0,
});

/** The parts of a user item this function reads. */
export interface StoredUser {
  idpSubject: string;
  /** Absent until the user's first completed match. */
  lifetimeStats: LifetimeStats | undefined;
  /** Optimistic-locking version; absent only on items written without one. */
  version: number | undefined;
  /**
   * The matchId of the last match applied to this user's stats, written in the same update as the stats. A message
   * whose matchId equals it has already been applied (see updateUserStats).
   */
  lastAppliedMatchId: string | undefined;
}

export interface UserRepository {
  /** Strongly consistent, so a read-modify-write starts from the latest version. */
  findById(idpSubject: string): Promise<StoredUser | undefined>;

  /**
   * Writes only lifetimeStats, version and (when {@link matchId} is given) lastAppliedMatchId, and only if the item
   * still has {@link readVersion} and still exists. Throws {@link VersionConflictError} if not. Without a matchId the
   * stored lastAppliedMatchId is left as it is.
   */
  saveLifetimeStats(
    idpSubject: string,
    stats: LifetimeStats,
    readVersion: number | undefined,
    matchId: string | undefined,
  ): Promise<void>;
}

/** The user changed (or was deleted) between our read and our write. */
export class VersionConflictError extends Error {
  constructor(idpSubject: string, options?: ErrorOptions) {
    super(`User ${idpSubject} was modified since it was read`, options);
    this.name = 'VersionConflictError';
  }
}

export const MAX_SAVE_ATTEMPTS = 3;

/**
 * LOCAL and AI matches update the initiator only; REMOTE matches update both players.
 *
 * Safe to run again for the same match: each user's update records the matchId, and a user who already has it is
 * skipped. That matters for REMOTE matches, where the initiator can be saved and the challenged player's save then
 * fail; the message is retried, and without the marker the initiator would be counted twice.
 *
 * One marker per user is enough because every message shares one FIFO message group: while a message is being
 * retried, no later message is processed, so nothing can overwrite the marker in between. Limits: a message with no
 * matchId can't be recognised and is applied again, and so is a message redriven from the DLQ after later matches.
 */
export async function persistMatchStats(matchState: MatchState, userRepository: UserRepository): Promise<void> {
  const initiator = matchState.initiatorUserMatchState;
  const challenged = matchState.challengedUserMatchState;
  const startingScore = matchState.initialStartingScore;
  const initiatorWon = isInitiatorWinner(matchState);
  const matchId = matchState.matchId ?? undefined;

  switch (matchState.gameMode) {
    case 'LOCAL':
    case 'AI':
      await updateUserStats(userRepository, matchId, initiator.subject, initiator, startingScore, initiatorWon);
      break;
    case 'REMOTE':
      if (challenged.subject == null) {
        // Checked before any write, so a bad message doesn't update the initiator and then fail.
        throw new Error(`REMOTE match ${matchState.matchId} has no challenged user subject`);
      }
      await updateUserStats(userRepository, matchId, initiator.subject, initiator, startingScore, initiatorWon);
      await updateUserStats(userRepository, matchId, challenged.subject, challenged, startingScore, !initiatorWon);
      break;
  }
}

async function updateUserStats(
  userRepository: UserRepository,
  matchId: string | undefined,
  subject: string,
  userMatchState: UserMatchState,
  initialStartingScore: number,
  isUserWinner: boolean,
): Promise<void> {
  // Another stats update (e.g. a retried message) can change the user between our read and our write. The write is
  // rejected if so (optimistic locking); re-read and re-apply the stats to the latest copy. match-engine's profile
  // edits write only name and location and leave version alone, so they never cause a conflict.
  for (let attempt = 1; ; attempt++) {
    const user = await userRepository.findById(subject);

    if (user === undefined) {
      logger.error(`Unable to persist match stats for User: ${subject}. User not found in DB.`, { subject });
      return;
    }

    if (matchId !== undefined && user.lastAppliedMatchId === matchId) {
      logger.info(`Match ${matchId} already applied to user: ${subject}; skipping`, { subject, matchId });
      return;
    }

    const stats = applyMatchStats(user.lifetimeStats, userMatchState, initialStartingScore, isUserWinner);

    try {
      await userRepository.saveLifetimeStats(subject, stats, user.version, matchId);
    } catch (error) {
      if (!(error instanceof VersionConflictError) || attempt >= MAX_SAVE_ATTEMPTS) {
        // Rethrow so the SQS message is retried and, if it keeps failing, dead-lettered.
        throw error;
      }
      logger.warn(
        `User ${subject} was modified concurrently; retrying stats update (attempt ${attempt + 1} of ${MAX_SAVE_ATTEMPTS})`,
        { subject, attempt: attempt + 1, maxAttempts: MAX_SAVE_ATTEMPTS },
      );
      continue;
    }

    logger.info(`Match stats persisted for user: ${subject}`, {
      // Once per player per match (a retried message with a matchId is skipped above): counts completed matches.
      event: 'match_completed',
      matchId,
      subject,
      matchWon: isUserWinner,
      bestLeg: userMatchState.bestLeg,
      highestCheckout: userMatchState.highestCheckout,
      oneHundredPlus: userMatchState.oneHundredCount,
      oneHundredFortyPlus: userMatchState.oneHundredAndFortyCount,
      oneHundredEighty: userMatchState.oneHundredAndEightyCount,
      totalDartsThrown: userMatchState.totalMatchDartsThrown,
      firstNineScore: userMatchState.firstNineScore,
      firstNineDartsThrown: userMatchState.firstNineDartsThrown,
      dartsAtDouble: userMatchState.dartsAtDouble,
      doublesHit: userMatchState.doublesHit,
    });
    return;
  }
}

/** Returns the new stats; doesn't modify {@link current}. */
export function applyMatchStats(
  current: LifetimeStats | undefined,
  userMatchState: UserMatchState,
  initialStartingScore: number,
  isUserWinner: boolean,
): LifetimeStats {
  // No stats are set when match-engine registers the user, so the first match starts from zero.
  const stats: LifetimeStats = { ...EMPTY_LIFETIME_STATS, ...current };

  stats.gamesPlayed += 1;
  if (isUserWinner) {
    stats.gamesWon += 1;
  }

  stats.highestCheckout = Math.max(stats.highestCheckout, userMatchState.highestCheckout);

  // Best leg (fewest darts) only means something for 501. 0 means "none recorded".
  if (initialStartingScore === 501) {
    const bestLeg = userMatchState.bestLeg;
    if (bestLeg > 0) {
      stats.bestLeg = stats.bestLeg === 0 ? bestLeg : Math.min(stats.bestLeg, bestLeg);
    }
  }

  stats.oneHundredPlusScores += userMatchState.oneHundredCount;
  stats.oneHundredFortyPlusScores += userMatchState.oneHundredAndFortyCount;
  stats.oneHundredEightyScores += userMatchState.oneHundredAndEightyCount;
  stats.numberOfDartsThrown += userMatchState.totalMatchDartsThrown;
  stats.totalScore += userMatchState.totalMatchScore;
  stats.firstNineScore += userMatchState.firstNineScore;
  stats.firstNineDartsThrown += userMatchState.firstNineDartsThrown;
  stats.dartsAtDouble += userMatchState.dartsAtDouble;
  stats.doublesHit += userMatchState.doublesHit;

  return stats;
}

/** More legs wins; a draw counts as a challenger win (as before). */
export function isInitiatorWinner(matchState: MatchState): boolean {
  return matchState.initiatorUserMatchState.legsWon > matchState.challengedUserMatchState.legsWon;
}
