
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
  bestLeg: number;
  oneHundredAndEightyCount: number;
  oneHundredAndFortyCount: number;
  oneHundredCount: number;
  legsWon: number;
  totalMatchScore: number;
  totalMatchDartsThrown: number;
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
