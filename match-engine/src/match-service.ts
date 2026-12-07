import { logger } from './config';
import { conflict, notFound } from './http';
import { checkSameMatch, requireInitiator } from './match-access';
import type { MatchConfigRequest, MatchState, UserMatchState } from './match-state';

/** The matches table. Expired matches read as absent. */
export interface MatchRepository {
  findById(matchId: string): Promise<MatchState | undefined>;
  /** Writes the whole match and pushes its expiry forward. */
  save(matchState: MatchState): Promise<void>;
}

/** Sends a completed match to match-completion. Never throws: a failure is logged (D9). */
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
    };

    await this.matchRepository.save(matchState);
    logger.info(`New match stored with id: ${matchState.matchId}`, { matchId: matchState.matchId });
    return matchState.matchId!;
  }

  /**
   * Saves the UI's copy of the match, and publishes it once it's completed. The UI saves at the end of each leg, and
   * retries a save that failed, so an update can arrive late or twice:
   * - once the stored match is completed, further updates change nothing. A retried final save would otherwise publish
   *   the match again, and its stats would be counted twice;
   * - an update with fewer legs played than the stored match is rejected, so a stale tab or device can't overwrite
   *   newer progress.
   */
  async updateState(matchId: string, callerSubject: string, update: MatchState): Promise<void> {
    const stored = await this.load(matchId);
    requireInitiator(matchId, stored, callerSubject);
    checkSameMatch(matchId, stored, update);

    if (stored.matchStatus === 'COMPLETED') {
      logger.info('Match already completed: update ignored', { matchId });
      return;
    }
    if (legsPlayed(update) < legsPlayed(stored)) {
      throw conflict(`Update for match ${matchId} has fewer legs played than the stored match`);
    }

    // If a leg has just been won, clear both players' scores. Otherwise a refresh before the next leg's first throw
    // would restore the finished leg (remaining score 0).
    if (endsWithWinningScore(update.initiatorUserMatchState) || endsWithWinningScore(update.challengedUserMatchState)) {
      update.initiatorUserMatchState.scores = [];
      update.challengedUserMatchState.scores = [];
      logger.info('Scores cleared', { matchId });
    }

    await this.matchRepository.save(update);
    logger.info(`MatchState updated for match id: ${matchId}`, { matchId });

    if (update.matchStatus === 'COMPLETED') {
      await this.publisher.publishMatchComplete(update);
    }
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
    scores: [],
  };
}

/** Legs finished so far, by either player. Never goes down during a match. */
function legsPlayed(match: MatchState): number {
  return match.initiatorUserMatchState.legsWon + match.challengedUserMatchState.legsWon;
}

function endsWithWinningScore(player: UserMatchState): boolean {
  return player.scores.at(-1)?.winningScore === true;
}
