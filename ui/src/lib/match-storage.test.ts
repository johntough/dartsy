import { describe, expect, it } from "vitest";
import {
  afterSave,
  bestLegAfter,
  furtherOn,
  isSaveOwed,
  normaliseRestored,
  planRestore,
  readStoredMatch,
  storedMatchEntry,
} from "@/lib/match-storage";
import type { Leg, MatchData, RoundScore, UserMatchState } from "@/lib/types";

function player(subject: string, change: Partial<UserMatchState> = {}): UserMatchState {
  return {
    subject,
    name: subject,
    location: "GB",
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
    ...change,
  };
}

function match(initiator: Partial<UserMatchState> = {}, challenged: Partial<UserMatchState> = {}): MatchData {
  return {
    matchId: "m1",
    matchStatus: "IN_PROGRESS",
    gameMode: "LOCAL",
    initialStartingScore: 501,
    totalLegs: 3,
    currentLegStarterPlayerSubject: "user1_subject",
    currentTurnPlayerSubject: "user1_subject",
    initiatorUserMatchState: player("alice", initiator),
    challengedUserMatchState: player("user2_subject", challenged),
    legs: [],
  };
}

const throws = (n: number, winningLast = false): RoundScore[] =>
  Array.from({ length: n }, (_, i) => ({
    userSubject: "x",
    roundIndex: i + 1,
    roundScore: 60,
    winningScore: winningLast && i === n - 1,
    dartsAtDouble: 0,
  }));

describe("readStoredMatch", () => {
  const raw = (value: unknown) => JSON.stringify(value);

  it("reads an entry written for the same user", () => {
    const entry = storedMatchEntry(match({ legsWon: 1 }), "alice", 1);

    expect(readStoredMatch(raw(entry), "alice")).toEqual(entry);
  });

  // A newly registered user has no location (and may have no name) until they edit their profile: match-engine
  // returns null for both, and the match copies them. Rejecting these lost every such user's match on refresh.
  it("reads a match whose players have no name or location", () => {
    const noProfile = { name: null, location: null } as unknown as Partial<UserMatchState>;
    const entry = storedMatchEntry(match(noProfile, noProfile), "alice", 0);

    expect(readStoredMatch(raw(entry), "alice")).toEqual(entry);
  });

  it("reads a match stored before the first 9 totals as having 0 of them", () => {
    const entry = storedMatchEntry(match({ totalMatchScore: 100, totalMatchDartsThrown: 3 }), "alice", 0);
    const old = JSON.parse(raw(entry));
    delete old.match.initiatorUserMatchState.firstNineScore;
    delete old.match.initiatorUserMatchState.firstNineDartsThrown;

    expect(readStoredMatch(raw(old), "alice")?.match.initiatorUserMatchState).toMatchObject({
      totalMatchScore: 100,
      firstNineScore: 0,
      firstNineDartsThrown: 0,
    });
  });

  it("reads a match stored before the checkout % as having 0 darts at a double, and legs without them", () => {
    const leg: Leg = { starter: "initiator", winner: "challenged", checkoutDarts: 2, initiator: [100], challenged: [501] };
    const entry = storedMatchEntry({ ...match({ scores: throws(1) }), legs: [leg] }, "alice", 0);
    const old = JSON.parse(raw(entry));
    delete old.match.initiatorUserMatchState.dartsAtDouble;
    delete old.match.initiatorUserMatchState.doublesHit;
    delete old.match.initiatorUserMatchState.scores[0].dartsAtDouble;

    const read = readStoredMatch(raw(old), "alice")?.match;
    expect(read?.initiatorUserMatchState).toMatchObject({ dartsAtDouble: 0, doublesHit: 0 });
    expect(read?.initiatorUserMatchState.scores[0].dartsAtDouble).toBe(0);
    expect(read?.legs).toEqual([leg]);
  });

  it("reads a match stored before the match history as having no legs, and keeps the legs of one after", () => {
    const leg: Leg = { starter: "initiator", winner: "challenged", checkoutDarts: 2, initiator: [100], challenged: [501] };
    const old = JSON.parse(raw(storedMatchEntry(match(), "alice", 0)));
    delete old.match.legs;

    expect(readStoredMatch(raw(old), "alice")?.match.legs).toEqual([]);
    expect(readStoredMatch(raw(storedMatchEntry({ ...match(), legs: [leg] }, "alice", 0)), "alice")?.match.legs).toEqual([leg]);
  });

  it("keeps a null best leg, as JSON stores the UI's 'none yet'", () => {
    const entry = storedMatchEntry(match(), "alice", 0);

    expect(readStoredMatch(raw(entry), "alice")?.match.initiatorUserMatchState.bestLeg).toBeNull();
  });

  it.each([
    ["nothing stored", null, "alice"],
    ["unreadable JSON", "{not json", "alice"],
    ["the old matchId-only value", '"m1"', "alice"],
    ["another version", raw({ ...storedMatchEntry(match(), "alice", 0), version: 2 }), "alice"],
    ["another user's match", raw(storedMatchEntry(match(), "alice", 0)), "bob"],
    ["no signed-in user", raw(storedMatchEntry(match(), "alice", 0)), ""],
    ["a match missing its players", raw({ ...storedMatchEntry(match(), "alice", 0), match: { matchId: "m1" } }), "alice"],
  ])("ignores %s", (_, value, owner) => {
    expect(readStoredMatch(value, owner)).toBeUndefined();
  });
});

describe("furtherOn", () => {
  it("prefers more legs played, whichever side it's on", () => {
    const behind = match({ legsWon: 1, scores: throws(9) });
    const ahead = match({ legsWon: 1 }, { legsWon: 1 });

    expect(furtherOn(behind, ahead)).toBe(ahead);
    expect(furtherOn(ahead, behind)).toBe(ahead);
  });

  it("then prefers more throws in the current leg", () => {
    const behind = match({ scores: throws(2) }, { scores: throws(1) });
    const ahead = match({ scores: throws(2) }, { scores: throws(2) });

    expect(furtherOn(behind, ahead)).toBe(ahead);
    expect(furtherOn(ahead, behind)).toBe(ahead);
  });

  it("keeps the first copy on a tie", () => {
    const browser = match({ scores: throws(2) });
    const server = match({ scores: throws(2) });

    expect(furtherOn(browser, server)).toBe(browser);
  });
});

describe("isSaveOwed", () => {
  it("is not owed mid-leg, once the last finished leg is saved", () => {
    expect(isSaveOwed(storedMatchEntry(match({ legsWon: 1, scores: throws(4) }), "alice", 1))).toBe(false);
  });

  it("is owed after a leg the server hasn't seen", () => {
    expect(isSaveOwed(storedMatchEntry(match({ legsWon: 1 }, { legsWon: 1 }), "alice", 1))).toBe(true);
  });

  it("is owed for a completed match until its final save is accepted", () => {
    const completed = { ...match({ legsWon: 2 }, { legsWon: 1 }), matchStatus: "COMPLETED" as const };

    expect(isSaveOwed(storedMatchEntry(completed, "alice", 2))).toBe(true);
    expect(isSaveOwed(storedMatchEntry(completed, "alice", 3))).toBe(false);
  });
});

describe("normaliseRestored", () => {
  it("starts the next leg when the last throw won a leg", () => {
    const restored = normaliseRestored(match({ legsWon: 1, scores: throws(5, true) }, { scores: throws(5) }));

    expect(restored.initiatorUserMatchState.scores).toEqual([]);
    expect(restored.challengedUserMatchState.scores).toEqual([]);
    expect(restored.initiatorUserMatchState.legsWon).toBe(1);
  });

  it("keeps the scores mid-leg, as copies", () => {
    const stored = match({ scores: throws(3) }, { scores: throws(2) });
    const restored = normaliseRestored(stored);

    expect(restored.initiatorUserMatchState.scores).toEqual(stored.initiatorUserMatchState.scores);
    expect(restored.initiatorUserMatchState.scores).not.toBe(stored.initiatorUserMatchState.scores);
    expect(restored.challengedUserMatchState.scores).toHaveLength(2);
  });

  it.each([
    [0, null],
    [null, null],
    [15, 15],
  ])("reads a best leg of %s as %s", (bestLeg, expected) => {
    expect(normaliseRestored(match({ bestLeg })).initiatorUserMatchState.bestLeg).toBe(expected);
  });
});

describe("bestLegAfter", () => {
  it.each([
    ["none yet (null)", null, 18, 18],
    ["none yet (0, from the server)", 0, 18, 18],
    ["a better leg", 21, 18, 18],
    ["a worse leg", 15, 18, 15],
  ])("%s", (_, bestLeg, darts, expected) => {
    expect(bestLegAfter(bestLeg, darts)).toBe(expected);
  });
});

describe("afterSave", () => {
  const sent = match({ legsWon: 1 }, { legsWon: 1 });

  it("marks the sent legs saved, keeping whatever the match has moved on to since", () => {
    const latest = storedMatchEntry(match({ legsWon: 2, scores: throws(3) }, { legsWon: 1 }), "alice", 1);

    expect(afterSave(latest, sent)).toEqual({ ...latest, savedLegs: 2 });
  });

  it("never lowers the saved legs (a later save already counted more)", () => {
    const latest = storedMatchEntry(sent, "alice", 3);

    expect(afterSave(latest, sent)).toEqual(latest);
  });

  it("removes a completed match once all its legs are saved", () => {
    const completed = { ...match({ legsWon: 2 }, { legsWon: 1 }), matchStatus: "COMPLETED" as const };

    expect(afterSave(storedMatchEntry(completed, "alice", 2), completed)).toBe("remove");
  });

  it("keeps a completed match that finished while an earlier leg's save was in flight", () => {
    const completed = { ...match({ legsWon: 2 }, { legsWon: 1 }), matchStatus: "COMPLETED" as const };

    expect(afterSave(storedMatchEntry(completed, "alice", 1), sent)).toMatchObject({ savedLegs: 2, match: completed });
  });

  it("changes nothing when nothing is stored, or another match is", () => {
    expect(afterSave(undefined, sent)).toBeUndefined();
    expect(afterSave(storedMatchEntry({ ...sent, matchId: "m2" }, "alice", 0), sent)).toBeUndefined();
  });
});

describe("planRestore", () => {
  const browser = match({ legsWon: 1, scores: throws(2) });
  const entry = storedMatchEntry(browser, "alice", 1);

  it("discards a match the server no longer has (expired, or not this user's)", () => {
    expect(planRestore(entry, { kind: "gone" })).toEqual({ kind: "discard" });
  });

  it("carries on from the browser's copy when the server can't be asked", () => {
    expect(planRestore(entry, { kind: "unavailable" })).toEqual({ kind: "continue", match: normaliseRestored(browser) });
  });

  it("carries on from the browser's copy when it's further on, or level", () => {
    const behind = match({ legsWon: 1 });

    expect(planRestore(entry, { kind: "found", match: behind })).toEqual({ kind: "continue", match: normaliseRestored(browser) });
    expect(planRestore(entry, { kind: "found", match: structuredClone(browser) }).kind).toBe("continue");
    expect(planRestore(entry, { kind: "found", match: structuredClone(browser) })).not.toHaveProperty("store", expect.anything());
  });

  it("takes the server's copy when it's further on, and stores it with all its legs saved", () => {
    const server = match({ legsWon: 1, scores: throws(1, true) }, { legsWon: 1 });

    expect(planRestore(entry, { kind: "found", match: server })).toEqual({
      kind: "continue",
      match: normaliseRestored(server),
      store: storedMatchEntry(server, "alice", 2),
    });
  });

  it("discards a match the server has as further on and completed (finished elsewhere)", () => {
    const server = { ...match({ legsWon: 2 }, { legsWon: 1 }), matchStatus: "COMPLETED" as const };

    expect(planRestore(entry, { kind: "found", match: server })).toEqual({ kind: "discard" });
  });
});
