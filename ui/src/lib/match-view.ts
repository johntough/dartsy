import type { MatchData, RoundScore, UserMatchState } from "@/lib/types";
import { threeDartAverage } from "@/lib/visit";

/*
 * What the scoring screen shows of a match, worked out from the match alone: the scorer's (use-scorer.ts), and a
 * viewer's of a tournament match (spec: tournament-live-viewing, D13), so the two never differ.
 */

export type Player = "player1" | "player2";
export type LegHistory = { player1: RoundScore[]; player2: RoundScore[] };

export type PlayerStats = {
  highestCheckout: number;
  bestLeg: number | null; // in darts; null until the player wins a leg
  oneHundredAndEightyCount: number;
  oneHundredAndFortyCount: number;
  oneHundredCount: number;
  totalMatchScore: number;
  totalMatchDartsThrown: number;
  firstNineScore: number;
  firstNineDartsThrown: number;
  dartsAtDouble: number;
  doublesHit: number;
};

export type GameAverages = { player1: number; player2: number };

export type GameConfig = {
  initialScore: number;
  legs: number;
  legsWon: { player1: number; player2: number };
  player1Name: string;
  player2Name: string;
  player2Subject: string;
  player1Location: string;
};

const INITIAL_PLAYER_STATS: PlayerStats = {
  highestCheckout: 0,
  bestLeg: null,
  oneHundredAndEightyCount: 0,
  oneHundredAndFortyCount: 0,
  oneHundredCount: 0,
  totalMatchScore: 0,
  totalMatchDartsThrown: 0,
  firstNineScore: 0,
  firstNineDartsThrown: 0,
  dartsAtDouble: 0,
  doublesHit: 0,
};

const statsOf = (state: UserMatchState): PlayerStats => ({
  highestCheckout: state.highestCheckout,
  bestLeg: state.bestLeg,
  oneHundredAndEightyCount: state.oneHundredAndEightyCount,
  oneHundredAndFortyCount: state.oneHundredAndFortyCount,
  oneHundredCount: state.oneHundredCount,
  totalMatchScore: state.totalMatchScore,
  totalMatchDartsThrown: state.totalMatchDartsThrown,
  firstNineScore: state.firstNineScore,
  firstNineDartsThrown: state.firstNineDartsThrown,
  dartsAtDouble: state.dartsAtDouble,
  doublesHit: state.doublesHit,
});

const left = (match: MatchData, state: UserMatchState) =>
  match.initialStartingScore - state.scores.reduce((sum, visit) => sum + visit.roundScore, 0);

const legAverage = (visits: RoundScore[]) =>
  threeDartAverage(visits.reduce((sum, visit) => sum + visit.roundScore, 0), visits.length * 3);

export type MatchView = ReturnType<typeof matchView>;

/** The scoreboard, the leg's history and the stats of `match`; for no match, a blank one. */
export function matchView(match: MatchData | null) {
  const top = match?.initiatorUserMatchState;
  const bottom = match?.challengedUserMatchState;
  const gameConfig: GameConfig | null =
    match === null
      ? null
      : {
          initialScore: match.initialStartingScore,
          legs: match.totalLegs,
          player1Name: top!.name,
          player2Name: bottom!.name,
          player2Subject: bottom!.subject,
          player1Location: top!.location,
          legsWon: { player1: top!.legsWon, player2: bottom!.legsWon },
        };
  const stats = {
    player1: top === undefined ? { ...INITIAL_PLAYER_STATS } : statsOf(top),
    player2: bottom === undefined ? { ...INITIAL_PLAYER_STATS } : statsOf(bottom),
  };
  const legHistory: LegHistory = { player1: top?.scores ?? [], player2: bottom?.scores ?? [] };
  return {
    gameConfig,
    scores: match === null ? { player1: 0, player2: 0 } : { player1: left(match, top!), player2: left(match, bottom!) },
    currentPlayer: (match?.currentTurnPlayerSubject === "user1_subject" ? "player1" : "player2") as Player,
    legStarter: (match?.currentLegStarterPlayerSubject === "user1_subject" ? "player1" : "player2") as Player,
    stats,
    legHistory,
    matchAverages: {
      player1: threeDartAverage(stats.player1.totalMatchScore, stats.player1.totalMatchDartsThrown),
      player2: threeDartAverage(stats.player2.totalMatchScore, stats.player2.totalMatchDartsThrown),
    },
    firstNineAverages: {
      player1: threeDartAverage(stats.player1.firstNineScore, stats.player1.firstNineDartsThrown),
      player2: threeDartAverage(stats.player2.firstNineScore, stats.player2.firstNineDartsThrown),
    },
    // Every visit of the leg counted as three darts, the checkout included: the darts of a checkout visit aren't kept per
    // leg, only in the match total.
    checkoutPercentages: {
      player1: { hit: stats.player1.doublesHit, darts: stats.player1.dartsAtDouble },
      player2: { hit: stats.player2.doublesHit, darts: stats.player2.dartsAtDouble },
    },
    legAverages: { player1: legAverage(legHistory.player1), player2: legAverage(legHistory.player2) },
    player1Name: top?.name ?? "",
    player2Name: bottom?.name ?? "",
  };
}
