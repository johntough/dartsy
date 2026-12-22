import { describe, expect, it } from "vitest";
import { toBoard, toScorer } from "@/lib/board-device";
import {
  type CurrentLeg,
  type LiveEvent,
  type LiveMatch,
  type Watched,
  applyEvent,
  completeMatchData,
  liveMatchData,
  readLiveEvent,
  readLiveMatch,
} from "@/lib/live-match";
import { newMatch } from "@/lib/match-requests";
import type { MatchData } from "@/lib/types";
import { applyVisit } from "@/lib/visit";

const INFO = { matchIndex: 4, top: "Ann", bottom: "Bob", round: "Final", bestOf: 3, startingScore: 501 };

/** A board's match, as tournament-service keeps it: Ann (top) throwing first, or Bob. */
function boardMatch(starter: "top" | "bottom" = "top"): MatchData {
  const match = newMatch("t-1:4:9", { idpSubject: "top", name: "Ann", location: "none" }, { initialScore: 501, legs: 3, player2Name: "Bob", player2Subject: "bottom" });
  const turn = starter === "top" ? "user1_subject" : "user2_subject";
  return toBoard({ ...match, currentLegStarterPlayerSubject: turn, currentTurnPlayerSubject: turn });
}

const leg = (starter: "top" | "bottom", top: number[], bottom: number[]): CurrentLeg => ({
  starter,
  visits: { top: top.map((score) => ({ score, dartsAtDouble: 0 })), bottom: bottom.map((score) => ({ score, dartsAtDouble: 0 })) },
});

const live = (change: Partial<LiveMatch> = {}): LiveMatch => ({
  state: "live",
  board: 2,
  match: INFO,
  attempt: 9,
  legsPlayed: 1,
  seq: 5,
  matchState: boardMatch(),
  currentLeg: null,
  ...change,
});

describe("readLiveMatch (tournament-live-viewing, D8)", () => {
  it("reads each state, its board's match ready for the scorer", () => {
    const matchState = boardMatch();
    expect(readLiveMatch({ state: "pending", board: null, match: null })).toEqual({ state: "pending", board: null, match: null });
    expect(readLiveMatch({ state: "waiting", board: 2, match: INFO })).toEqual({ state: "waiting", board: 2, match: INFO });
    const read = readLiveMatch({ ...live({ matchState, currentLeg: leg("top", [60], []) }) });
    expect(read).toMatchObject({ state: "live", attempt: 9, legsPlayed: 1, seq: 5, currentLeg: leg("top", [60], []) });
    expect(readLiveMatch({ state: "complete", board: null, match: INFO, matchState: null })).toMatchObject({ matchState: null });
  });

  it("refuses a body that isn't one", () => {
    expect(() => readLiveMatch({ state: "live", board: 2, match: INFO })).toThrow();
    expect(() => readLiveMatch({ state: "watching" })).toThrow();
    expect(() => readLiveMatch({ ...live(), currentLeg: { starter: "left", visits: { top: [], bottom: [] } } })).toThrow();
  });
});

describe("readLiveEvent (D7)", () => {
  it("reads each event, and ignores one it doesn't know", () => {
    const matchState = boardMatch();
    for (const type of ["started", "leg", "complete"] as const) {
      expect(readLiveEvent({ type, attempt: 9, legsPlayed: 0, seq: 0, matchState })).toMatchObject({ type, matchState: { matchId: "t-1:4:9" } });
    }
    expect(readLiveEvent({ type: "visit", attempt: 9, legsPlayed: 1, seq: 7, currentLeg: leg("top", [60], []) })).toMatchObject({ seq: 7 });
    expect(readLiveEvent({ type: "stopped", attempt: 9 })).toEqual({ type: "stopped", attempt: 9 });
    expect(readLiveEvent({ type: "leg", attempt: 9, legsPlayed: 1, seq: 3, matchState })).toBeUndefined();
    expect(readLiveEvent({ type: "replay" })).toBeUndefined();
    expect(readLiveEvent("visit")).toBeUndefined();
  });
});

describe("applyEvent (D7)", () => {
  const matchState = boardMatch("bottom");
  const visit = (change: Partial<Extract<LiveEvent, { type: "visit" }>> = {}): LiveEvent => ({
    type: "visit",
    attempt: 9,
    legsPlayed: 1,
    seq: 6,
    currentLeg: leg("bottom", [], [41]),
    ...change,
  });
  const legEnd = (type: "started" | "leg" | "complete", legsPlayed: number, attempt = 9): LiveEvent => ({ type, attempt, legsPlayed, seq: 0, matchState });

  it("shows a newer visit of the leg, and drops one that isn't newer", () => {
    expect(applyEvent(live(), visit())).toEqual({ watched: live({ seq: 6, currentLeg: leg("bottom", [], [41]) }), refetch: false });
    expect(applyEvent(live(), visit({ seq: 5 }))).toEqual({ watched: live(), refetch: false });
    expect(applyEvent(live(), visit({ seq: 4 }))).toEqual({ watched: live(), refetch: false });
    expect(applyEvent(live(), visit({ legsPlayed: 0, seq: 99 }))).toEqual({ watched: live(), refetch: false });
  });

  it("reads again for a visit of a leg it hasn't seen the start of", () => {
    expect(applyEvent(live(), visit({ legsPlayed: 2, seq: 1 }))).toEqual({ watched: live(), refetch: true });
  });

  it("starts the next leg afresh at a leg's end, and drops one it has", () => {
    const watched = live({ currentLeg: leg("top", [60], [45]) });
    expect(applyEvent(watched, legEnd("leg", 2))).toEqual({
      watched: live({ legsPlayed: 2, seq: 0, matchState, currentLeg: null }),
      refetch: false,
    });
    expect(applyEvent(watched, legEnd("leg", 1))).toEqual({ watched, refetch: false });
    expect(applyEvent(watched, legEnd("leg", 0))).toEqual({ watched, refetch: false });
  });

  it("finishes the match, or stops it, for the attempt watched", () => {
    expect(applyEvent(live(), legEnd("complete", 3))).toEqual({
      watched: { state: "complete", board: null, match: INFO, matchState },
      refetch: false,
    });
    expect(applyEvent(live(), { type: "stopped", attempt: 9 })).toEqual({
      watched: { state: "stopped", board: 2, match: INFO, attempt: 9 },
      refetch: false,
    });
    expect(applyEvent(live(), legEnd("started", 0))).toEqual({ watched: live(), refetch: false });
  });

  it("drops anything from an earlier attempt, and reads again for a later one", () => {
    for (const event of [visit({ attempt: 8, seq: 99 }), legEnd("complete", 3, 8), { type: "stopped" as const, attempt: 8 }]) {
      expect(applyEvent(live(), event), event.type).toEqual({ watched: live(), refetch: false });
    }
    for (const event of [visit({ attempt: 10, legsPlayed: 0, seq: 1 }), legEnd("started", 0, 10), { type: "stopped" as const, attempt: 10 }]) {
      expect(applyEvent(live(), event), event.type).toEqual({ watched: live(), refetch: true });
    }
  });

  it("reads again for any event about a match that isn't live yet, as it can't say which board it's on", () => {
    const waiting: Watched = { state: "waiting", board: 2, match: INFO };
    const pending: Watched = { state: "pending", board: null, match: null };
    for (const watched of [waiting, pending]) {
      expect(applyEvent(watched, legEnd("started", 0))).toEqual({ watched, refetch: true });
      expect(applyEvent(watched, visit())).toEqual({ watched, refetch: true });
    }
  });

  it("is interested in a stopped match again only once it's started afresh", () => {
    const stopped: Watched = { state: "stopped", board: 2, match: INFO, attempt: 9 };
    expect(applyEvent(stopped, visit())).toEqual({ watched: stopped, refetch: false });
    expect(applyEvent(stopped, legEnd("started", 0, 8))).toEqual({ watched: stopped, refetch: false });
    expect(applyEvent(stopped, legEnd("started", 0, 10))).toEqual({ watched: stopped, refetch: true });
    expect(applyEvent(stopped, { type: "stopped", attempt: 9 })).toEqual({ watched: stopped, refetch: false });
  });

  it("changes nothing once the match is over", () => {
    const complete: Watched = { state: "complete", board: null, match: INFO, matchState };
    for (const event of [visit(), legEnd("started", 0, 10), legEnd("complete", 3)]) {
      expect(applyEvent(complete, event)).toEqual({ watched: complete, refetch: false });
    }
  });
});

describe("liveMatchData (D13)", () => {
  /** The scorer's own match after the same visits: what the board shows. */
  const scored = (starter: "top" | "bottom", visits: [player: "player1" | "player2", score: number, dartsAtDouble?: number][]) =>
    visits.reduce(
      (match, [player, score, dartsAtDouble = 0]) => applyVisit(match, player, { kind: "score", score, dartsAtDouble }),
      toScorer(boardMatch(starter)),
    );

  it("is the board's match as of its last leg, when no visit has been sent", () => {
    expect(liveMatchData({ matchState: boardMatch(), currentLeg: null })).toEqual(toScorer(boardMatch()));
  });

  it("plays the leg under way on it, the starter first, as the board's scorer did", () => {
    expect(liveMatchData({ matchState: boardMatch("top"), currentLeg: leg("top", [60, 100], [45]) })).toEqual(
      scored("top", [["player1", 60], ["player2", 45], ["player1", 100]]),
    );
    const visits = { top: [{ score: 0, dartsAtDouble: 2 }], bottom: [{ score: 26, dartsAtDouble: 0 }, { score: 180, dartsAtDouble: 0 }] };
    expect(liveMatchData({ matchState: boardMatch("bottom"), currentLeg: { starter: "bottom", visits } })).toEqual(
      scored("bottom", [["player2", 26], ["player1", 0, 2], ["player2", 180]]),
    );
  });

  it("starts from a cleared leg if the match was saved as a leg was won", () => {
    const won = applyVisit(scored("top", [["player1", 180], ["player2", 60], ["player1", 180]]), "player2", { kind: "score", score: 0, dartsAtDouble: 0 });
    const atLegEnd = applyVisit(won, "player1", { kind: "checkout", score: 141, darts: 3, dartsAtDouble: 1 });
    const data = liveMatchData({ matchState: toBoard(atLegEnd), currentLeg: leg("bottom", [], [100]) });
    expect(data.initiatorUserMatchState.scores).toEqual([]);
    expect(data.challengedUserMatchState.scores.map((visit) => visit.roundScore)).toEqual([100]);
    expect(data.initiatorUserMatchState.legsWon).toBe(1);
  });

  it("leaves out a leg that doesn't start with the match's next starter", () => {
    expect(liveMatchData({ matchState: boardMatch("top"), currentLeg: leg("bottom", [], [60]) })).toEqual(toScorer(boardMatch("top")));
  });
});

describe("completeMatchData", () => {
  it("is the finished match for the scorer, with no best leg read as none", () => {
    const match = boardMatch();
    const finished = { ...match, matchStatus: "COMPLETED" as const, initiatorUserMatchState: { ...match.initiatorUserMatchState, bestLeg: 0 } };
    const data = completeMatchData(finished);
    expect(data.initiatorUserMatchState.bestLeg).toBeNull();
    expect(data.matchStatus).toBe("COMPLETED");
    expect(data.currentLegStarterPlayerSubject).toBe("user1_subject");
  });
});
