import type { MatchConfigRequest, MatchData, UserMatchState } from "@/lib/types";

/*
 * The bodies the UI sends to match-engine, built here rather than inline in use-game so they can be checked against
 * match-engine's own request schemas (match-requests.contract.test.ts). The score updates (PUT .../updateState) send
 * the MatchData that newMatch starts and applyVisit (visit.ts) advances.
 */

/** The signed-in player, as far as the requests need. */
export interface RequestProfile {
  idpSubject: string;
  name: string;
  location: string;
}

/** The new-match settings, as far as the requests need. */
export interface RequestMatchConfig {
  initialScore: number;
  legs: number;
  player2Name: string;
  player2Subject: string;
}

/** POST /match/local/configure. The server takes the initiator from the token, whatever this says. */
export function configureRequest(profile: RequestProfile, config: RequestMatchConfig): MatchConfigRequest {
  return {
    initiatorUserSubject: profile.idpSubject,
    initiatorUserName: profile.name,
    initiatorUserLocation: profile.location,
    challengedUserSubject: config.player2Subject,
    challengedUserName: config.player2Name,
    challengedUserLocation: "",
    gameMode: "LOCAL",
    initialStartingScore: config.initialScore,
    totalLegs: config.legs,
    currentLegStarterPlayerSubject: "user1_subject",
    currentTurnPlayerSubject: "user1_subject",
  };
}

/** The match the UI plays and saves, once the server has created it with this ID. */
export function newMatch(matchId: string, profile: RequestProfile, config: RequestMatchConfig): MatchData {
  return {
    matchId,
    matchStatus: "IN_PROGRESS",
    gameMode: "LOCAL",
    initialStartingScore: config.initialScore,
    totalLegs: config.legs,
    currentLegStarterPlayerSubject: "user1_subject",
    currentTurnPlayerSubject: "user1_subject",
    initiatorUserMatchState: newPlayer(profile.idpSubject, profile.name, profile.location),
    challengedUserMatchState: newPlayer(config.player2Subject, config.player2Name, "none"),
    legs: [],
  };
}

/** PUT /user/me/profile: only name and location can be changed; the user is the one in the token. */
export function profileUpdate(profile: Pick<RequestProfile, "name" | "location">): { name: string; location: string } {
  return { name: profile.name, location: profile.location };
}

function newPlayer(subject: string, name: string, location: string): UserMatchState {
  return {
    subject,
    name,
    location,
    highestCheckout: 0,
    bestLeg: null,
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
