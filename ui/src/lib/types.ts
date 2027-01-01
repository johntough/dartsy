
export type MatchStatus = 'IN_PROGRESS' | 'COMPLETED';
/** Only local two-player matches exist; the backend and match-completion still carry the field. */
export type GameMode = 'LOCAL';

export interface RoundScore {
  userSubject: string;
  roundIndex: number;
  roundScore: number;
  winningScore: boolean;
  /** Darts the player went for a double with in the visit, 0–3 (spec: checkout-percentage). */
  dartsAtDouble: number;
}

export interface UserMatchState {
  subject: string;
  name: string;
  location: string;
  highestCheckout: number;
  /** Fewest darts to win a leg in this match; null until the player wins one. */
  bestLeg: number | null;
  oneHundredAndEightyCount: number;
  oneHundredAndFortyCount: number;
  oneHundredCount: number;
  legsWon: number;
  totalMatchScore: number;
  totalMatchDartsThrown: number;
  /** Scored, and darts thrown, in the first three visits of every leg: the first 9 average. */
  firstNineScore: number;
  firstNineDartsThrown: number;
  /** Darts thrown at a double, and the ones that won a leg: the checkout %. */
  dartsAtDouble: number;
  doublesHit: number;
  scores: RoundScore[];
}

/** One of the two players of a match: the signed-in player who started it, or their opponent. */
export type LegSide = "initiator" | "challenged";

/**
 * A finished leg, recorded when it's won (spec: game-history): who threw first, who won, the darts the checkout used,
 * and each player's visit scores in order (a bust is 0). Kept in the match history once the match is complete.
 */
export interface Leg {
  starter: LegSide;
  winner: LegSide;
  checkoutDarts: number;
  initiator: number[];
  challenged: number[];
  /** Each player's darts at a double in the leg. Absent from legs finished before the checkout %. */
  dartsAtDouble?: Record<LegSide, number>;
}

export interface MatchData {
  matchId: string;
  matchStatus: MatchStatus;
  gameMode: GameMode;
  initialStartingScore: number;
  totalLegs: number;
  currentLegStarterPlayerSubject: string;
  currentTurnPlayerSubject: string;
  initiatorUserMatchState: UserMatchState;
  challengedUserMatchState: UserMatchState;
  /** The legs finished so far, oldest first. */
  legs: Leg[];
}

export interface MatchConfigRequest {
  initiatorUserSubject: string;
  initiatorUserName: string;
  initiatorUserLocation: string;
  challengedUserSubject: string;
  challengedUserName: string;
  challengedUserLocation: string;
  gameMode: GameMode;
  initialStartingScore: number,
  totalLegs: number;
  currentLegStarterPlayerSubject: string;
  currentTurnPlayerSubject: string;
}

/** The signed-in player's profile, from GET /user/me. Name and location are null until set (the server sends null). */
export type PlayerProfile = {
  name: string;
  idpSubject: string;
  email: string;
  location: string; // country code
  /** Whether they're emailed about tournaments they register for (spec: tournament-registration, D29). */
  tournamentEmails: boolean;
};

/** GET /user/me/lifetimeStats, plus the three figures the UI works out from it. */
export type LifetimeStats = {
  gamesPlayed: number;
  gamesWon: number;
  winPercentage: number;
  oneHundredPlusScores: number;
  oneHundredFortyPlusScores: number;
  oneHundredEightyScores: number;
  lifetimeAverage: number;
  highestCheckout: number;
  bestLeg: number;
  numberOfDartsThrown: number;
  totalScore: number;
  firstNineScore: number;
  firstNineDartsThrown: number;
  firstNineAverage: number;
  dartsAtDouble: number;
  doublesHit: number;
};

/** One player's totals for a match in the history. */
export interface HistoryPlayer {
  name: string | null;
  location: string | null;
  legsWon: number;
  highestCheckout: number;
  /** Fewest darts to win a leg in the match; 0 if the player won none. */
  bestLeg: number;
  oneHundredAndEightyCount: number;
  oneHundredAndFortyCount: number;
  oneHundredCount: number;
  totalMatchScore: number;
  totalMatchDartsThrown: number;
  firstNineScore: number;
  firstNineDartsThrown: number;
}

/** A completed match in the signed-in player's history: GET /user/me/matches. */
export interface MatchHistoryEntry {
  matchId: string;
  /** ISO-8601. */
  completedAt: string;
  initialStartingScore: number;
  totalLegs: number;
  won: boolean;
  opponentIsBot: boolean;
  /** The signed-in player, who started the match. */
  player: HistoryPlayer;
  opponent: HistoryPlayer;
}

/** A page of the history, newest first. nextCursor fetches the next page; null on the last. */
export interface MatchHistoryPage {
  matches: MatchHistoryEntry[];
  nextCursor: string | null;
}

/** A match from the history with its legs: GET /user/me/matches/{matchId}. No legs for a match from before them. */
export interface MatchHistoryDetail extends MatchHistoryEntry {
  legs: Leg[];
}

/** A finished Round the Board game in the signed-in player's history: GET /practice/roundTheBoard/history. */
export interface RoundTheBoardHistoryEntry {
  gameId: string;
  /** ISO-8601. */
  completedAt: string;
  totalDarts: number;
  /** Darts thrown at each double, double 1 first. */
  dartsPerDouble: number[];
}

/** A page of the Round the Board history, newest first. nextCursor fetches the next page; null on the last. */
export interface RoundTheBoardHistoryPage {
  games: RoundTheBoardHistoryEntry[];
  nextCursor: string | null;
  /** The player's personal best over all their games, not just this page's: fewest darts. Null with no games. */
  bestTotalDarts: number | null;
}

/** A finished Bob's 27 game in the signed-in player's history: GET /practice/bobs27/history. */
export interface Bobs27HistoryEntry {
  gameId: string;
  /** ISO-8601. */
  completedAt: string;
  score: number;
  /** Darts that hit in each round played, double 1 first: fewer than 21 rounds if it ended in a bust. */
  hitsPerDouble: number[];
}

/** A page of the Bob's 27 history, newest first. nextCursor fetches the next page; null on the last. */
export interface Bobs27HistoryPage {
  games: Bobs27HistoryEntry[];
  nextCursor: string | null;
  /** The player's highest score over all their games, not just this page's. Null until they finish one above 0. */
  bestScore: number | null;
}

/** A finished 121 Finish game in the signed-in player's history: GET /practice/finish121/history. */
export interface Finish121HistoryEntry {
  gameId: string;
  /** ISO-8601. */
  completedAt: string;
  /** Null, as attemptsToHighest is, if nothing was checked out. */
  highestCheckout: number | null;
  /** Every attempt up to and including the first that checked it out. */
  attemptsToHighest: number | null;
  /** Each attempt, in order: 0 for a miss, or the darts it was checked out within. */
  attempts: number[];
}

/** A page of the 121 Finish history, newest first. nextCursor fetches the next page; null on the last. */
export interface Finish121HistoryPage {
  games: Finish121HistoryEntry[];
  nextCursor: string | null;
  /**
   * The player's best over all their games, not just this page's: the highest checkout, and the fewest attempts it took.
   * Null until they finish a game with a checkout.
   */
  best: { checkout: number; attempts: number } | null;
}

/** A finished Cricket game in the signed-in player's history: GET /practice/cricket/history. */
export interface CricketHistoryEntry {
  gameId: string;
  /** ISO-8601. */
  completedAt: string;
  /** 1 to 6. */
  botLevel: number;
  firstThrower: "player" | "bot";
  won: boolean;
  /** The player's darts, the marks of theirs that counted, and their points. */
  darts: number;
  marks: number;
  points: number;
  botPoints: number;
  /** Each visit, in order, the player's and the bot's taking turns from firstThrower. */
  visits: string[][];
}

/** A page of the Cricket history, newest first. nextCursor fetches the next page; null on the last. */
export interface CricketHistoryPage {
  games: CricketHistoryEntry[];
  nextCursor: string | null;
  /** The player's best marks per round over all their games, won or lost, in hundredths. Null until they finish one. */
  best: number | null;
}
