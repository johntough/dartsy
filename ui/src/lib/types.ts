
export type MatchStatus = 'IN_PROGRESS' | 'COMPLETED';
/** Only local two-player matches exist; the backend and match-completion still carry the field. */
export type GameMode = 'LOCAL';

export interface RoundScore {
  userSubject: string;
  roundIndex: number;
  roundScore: number;
  winningScore: boolean;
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
  scores: RoundScore[];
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
};
