import type { Leg, UserMatchState } from '@dartsy/shared/match-state';
import type { BoardMatch } from './board-match';

/*
 * A board match's stats, as GET /user/me/matches/{matchId} returns a Play mode match's (match-engine/src/
 * match-history.ts), so the UI shows both the same way (spec: tournament-board-scoring, D6). `player` is the top one.
 */

/** One player's totals for the match. */
export interface DetailPlayer {
  name: string;
  location: null;
  legsWon: number;
  highestCheckout: number;
  bestLeg: number;
  oneHundredAndEightyCount: number;
  oneHundredAndFortyCount: number;
  oneHundredCount: number;
  totalMatchScore: number;
  totalMatchDartsThrown: number;
  firstNineScore: number;
  firstNineDartsThrown: number;
}

export interface MatchDetail {
  matchId: string;
  completedAt: string;
  initialStartingScore: number;
  totalLegs: number;
  /** Whether `player`, the top one, won. */
  won: boolean;
  opponentIsBot: false;
  player: DetailPlayer;
  opponent: DetailPlayer;
  legs: Leg[];
}

/** A complete match's. The names are the bracket's, which may have been corrected since it was played. */
export function toMatchDetail({ match, completedAt }: BoardMatch, names: { top: string; bottom: string }): MatchDetail {
  const { initiatorUserMatchState: top, challengedUserMatchState: bottom } = match;
  return {
    matchId: match.matchId!,
    completedAt: completedAt!,
    initialStartingScore: match.initialStartingScore,
    totalLegs: match.totalLegs,
    // Stryker disable next-line EqualityOperator: a complete match never has equal legs, so >= is the same.
    won: top.legsWon > bottom.legsWon,
    opponentIsBot: false,
    player: toPlayer(top, names.top),
    opponent: toPlayer(bottom, names.bottom),
    legs: match.legs,
  };
}

function toPlayer(player: UserMatchState, name: string): DetailPlayer {
  return {
    name,
    location: null,
    legsWon: player.legsWon,
    highestCheckout: player.highestCheckout,
    bestLeg: player.bestLeg,
    oneHundredAndEightyCount: player.oneHundredAndEightyCount,
    oneHundredAndFortyCount: player.oneHundredAndFortyCount,
    oneHundredCount: player.oneHundredCount,
    totalMatchScore: player.totalMatchScore,
    totalMatchDartsThrown: player.totalMatchDartsThrown,
    firstNineScore: player.firstNineScore,
    firstNineDartsThrown: player.firstNineDartsThrown,
  };
}
