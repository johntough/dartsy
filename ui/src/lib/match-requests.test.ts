import { describe, expect, it } from "vitest";
import { configureRequest, newMatch, profileUpdate } from "@/lib/match-requests";

/*
 * The request bodies, field by field. match-requests.contract.test.ts checks the same bodies against match-engine's
 * own schemas; this runs without match-engine (for the mutation tests).
 */

const profile = { idpSubject: "sub-alice", name: "Alice", location: "GB" };
const config = { initialScore: 501, legs: 3, player2Name: "Bob", player2Subject: "bot:4" };

describe("configureRequest", () => {
  it("names both players and the match settings, the initiator throwing first", () => {
    expect(configureRequest(profile, config)).toEqual({
      initiatorUserSubject: "sub-alice",
      initiatorUserName: "Alice",
      initiatorUserLocation: "GB",
      challengedUserSubject: "bot:4",
      challengedUserName: "Bob",
      challengedUserLocation: "",
      gameMode: "LOCAL",
      initialStartingScore: 501,
      totalLegs: 3,
      currentLegStarterPlayerSubject: "user1_subject",
      currentTurnPlayerSubject: "user1_subject",
    });
  });
});

describe("newMatch", () => {
  it("starts both players on nothing, in progress, with the initiator to throw", () => {
    const empty = {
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

    expect(newMatch("m1", profile, config)).toEqual({
      matchId: "m1",
      matchStatus: "IN_PROGRESS",
      gameMode: "LOCAL",
      initialStartingScore: 501,
      totalLegs: 3,
      currentLegStarterPlayerSubject: "user1_subject",
      currentTurnPlayerSubject: "user1_subject",
      initiatorUserMatchState: { subject: "sub-alice", name: "Alice", location: "GB", ...empty },
      challengedUserMatchState: { subject: "bot:4", name: "Bob", location: "none", ...empty },
      legs: [],
    });
  });
});

describe("profileUpdate", () => {
  it("sends only the name and location", () => {
    expect(profileUpdate({ ...profile, email: "alice@example.com" } as typeof profile)).toEqual({ name: "Alice", location: "GB" });
  });
});
