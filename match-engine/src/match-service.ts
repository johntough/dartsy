import { isDeepStrictEqual } from 'node:util';
import { logger } from './config';
import { conflict, notFound } from '@dartsy/shared/http';
import { checkSameMatch, requireInitiator } from './match-access';
import { requirePlausible } from '@dartsy/shared/match-rules';
import { type MatchConfigRequest, type MatchState, type UserMatchState, legsPlayed } from '@dartsy/shared/match-state';

/** The matches table. Expired matches read as absent. */
export interface MatchRepository {
  findById(matchId: string): Promise<MatchState | undefined>;
  /**
   * Writes the whole match and pushes its expiry forward, unless the stored copy is completed or has more legs played.
   * The check and the write are one step, so a save that read an older copy can't overwrite a newer one. Returns
   * false, writing nothing, if the stored copy won.
   */
  save(matchState: MatchState): Promise<boolean>;
}

/**
 * Sends a completed match to match-completion. Throws if it couldn't, so the score update fails and the UI sends it
 * again. Sending the same match twice is safe: the queue drops a repeat within 5 minutes (deduplication ID = matchId),
 * and match-completion skips a match it has already applied to a user (lastAppliedMatchId).
 */
export interface MatchCompletionPublisher {
  publishMatchComplete(matchState: MatchState): Promise<void>;
}

export class MatchService {
  constructor(
    private readonly matchRepository: MatchRepository,
    private readonly publisher: MatchCompletionPublisher,
    private readonly newMatchId: () => string = () => crypto.randomUUID(),
  ) {}

  /** Creates a local match started by the caller, whatever the body says the initiator is. Returns its ID. */
  async configure(callerSubject: string, request: MatchConfigRequest): Promise<string> {
    const matchState: MatchState = {
      matchId: this.newMatchId(),
      matchStatus: 'IN_PROGRESS',
      gameMode: 'LOCAL',
      initialStartingScore: request.initialStartingScore,
      totalLegs: request.totalLegs,
      currentLegStarterPlayerSubject: request.currentLegStarterPlayerSubject,
      currentTurnPlayerSubject: request.currentTurnPlayerSubject,
      initiatorUserMatchState: newPlayer(callerSubject, request.initiatorUserName, request.initiatorUserLocation),
      challengedUserMatchState: newPlayer(
        request.challengedUserSubject,
        request.challengedUserName,
        request.challengedUserLocation,
      ),
      legs: [],
    };

    // A new random ID, so there's no stored copy for the save rule to protect.
    await this.matchRepository.save(matchState);
    logger.info(`New match stored with id: ${matchState.matchId}`, { event: 'match_started', matchId: matchState.matchId });
    return matchState.matchId!;
  }

  /**
   * Saves the UI's copy of the match, and publishes it once it's completed. The UI saves at the end of each leg, and
   * resends a save that failed, so an update can arrive late or twice:
   * - once the stored match is completed, a different update changes nothing and isn't published: it's a stale copy
   *   from another tab or device, and that device's own save published the match;
   * - an update identical to the stored completed match is this same save arriving again: the SDK retrying a write that
   *   had committed, or the UI resending after the request failed between the save and the publish. It's published
   *   again, as the earlier attempt may not have published it; duplicates are dropped downstream (see
   *   {@link MatchCompletionPublisher});
   * - an update with fewer legs played than the stored match is rejected, so a stale tab or device can't overwrite
   *   newer progress.
   * Both rules are checked against the copy read here, and again by the repository as it writes, which catches a save
   * from another tab or device landing in between.
   */
  async updateState(matchId: string, callerSubject: string, update: MatchState): Promise<void> {
    const stored = await this.load(matchId);
    requireInitiator(matchId, stored, callerSubject);
    checkSameMatch(matchId, stored, update);
    requirePlausible(matchId, update);

    // If a leg has just been won, clear both players' scores. Otherwise a refresh before the next leg's first throw
    // would restore the finished leg (remaining score 0). Done first, so the update compares equal to a stored copy of
    // itself.
    if (endsWithWinningScore(update.initiatorUserMatchState) || endsWithWinningScore(update.challengedUserMatchState)) {
      update.initiatorUserMatchState.scores = [];
      update.challengedUserMatchState.scores = [];
      logger.info('Scores cleared', { matchId });
    }

    if (stored.matchStatus === 'COMPLETED') {
      await this.publishIfSameSave(stored, update);
      return;
    }
    if (legsPlayed(update) < legsPlayed(stored)) {
      throw conflict(`Update for match ${matchId} has fewer legs played than the stored match`);
    }

    if (!(await this.matchRepository.save(update))) {
      // A save landed between our read and our write: another device's, or our own if the SDK retried a write that
      // had committed. The same rules apply to it.
      const latest = await this.load(matchId);
      if (latest.matchStatus === 'COMPLETED') {
        await this.publishIfSameSave(latest, update);
        return;
      }
      throw conflict(`Update for match ${matchId} lost to a concurrent save with more legs played`);
    }
    logger.info(`MatchState updated for match id: ${matchId}`, { matchId });

    if (update.matchStatus === 'COMPLETED') {
      await this.publisher.publishMatchComplete(update);
    }
  }

  /** For a match already stored as completed: publishes it again if this update is that same save, else ignores it. */
  private async publishIfSameSave(stored: MatchState, update: MatchState): Promise<void> {
    const matchId = stored.matchId;
    if (!sameState(stored, update)) {
      logger.info('Match already completed: update ignored', { matchId });
      return;
    }
    logger.info('Match already completed by this same update: publishing it again', { matchId });
    await this.publisher.publishMatchComplete(stored);
  }

  /** The stored match, for the UI to restore after a refresh. */
  async restore(matchId: string, callerSubject: string): Promise<MatchState> {
    const stored = await this.load(matchId);
    requireInitiator(matchId, stored, callerSubject);
    return stored;
  }

  private async load(matchId: string): Promise<MatchState> {
    const stored = await this.matchRepository.findById(matchId);
    if (stored === undefined) {
      logger.warn(`Match state not found for match id: ${matchId}`, { matchId });
      throw notFound(`Match ${matchId} not found`);
    }
    return stored;
  }
}

function newPlayer(subject: string | null, name: string | null, location: string | null): UserMatchState {
  return {
    subject,
    name,
    location,
    highestCheckout: 0,
    bestLeg: 0,
    oneHundredAndEightyCount: 0,
    oneHundredAndFortyCount: 0,
    oneHundredCount: 0,
    legsWon: 0,
    totalMatchScore: 0,
    totalMatchDartsThrown: 0,
    firstNineScore: 0,
    firstNineDartsThrown: 0,
    dartsAtDouble: 0,
    doublesHit: 0,
    scores: [],
  };
}

function endsWithWinningScore(player: UserMatchState): boolean {
  return player.scores.at(-1)?.winningScore === true;
}

/** Whether two matches are the same once stored: compared as JSON, as the repository keeps them. */
function sameState(a: MatchState, b: MatchState): boolean {
  return isDeepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
}
