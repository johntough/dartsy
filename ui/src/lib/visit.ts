import { dartsToFinish } from "@/lib/bot/strategy";
import { bestLegAfter, legsPlayed, throwsInCurrentLeg } from "@/lib/match-storage";
import type { Leg, LegSide, MatchData, RoundScore, UserMatchState } from "@/lib/types";

export type VisitPlayer = "player1" | "player2";

/**
 * A visit's result, however it was decided (typed in by the marker, or thrown by a bot):
 * - "score": the leg goes on;
 * - "bust": scores 0 (below 0, left on 1, or 0 without a double);
 * - "checkout": wins the leg with `score`, using `darts` darts (1–3) of the visit.
 * Each has the darts the player went for a double with (spec: checkout-percentage); a checkout's include the one that
 * hit.
 */
export type VisitOutcome =
  | { kind: "score"; score: number; dartsAtDouble: number }
  | { kind: "bust"; dartsAtDouble: number }
  | { kind: "checkout"; score: number; darts: number; dartsAtDouble: number };

const SUBJECT: Record<VisitPlayer, string> = { player1: "user1_subject", player2: "user2_subject" };
const other = (player: VisitPlayer): VisitPlayer => (player === "player1" ? "player2" : "player1");
export const stateKey = (player: VisitPlayer) =>
  player === "player1" ? ("initiatorUserMatchState" as const) : ("challengedUserMatchState" as const);
const legSide = (player: VisitPlayer): LegSide => (player === "player1" ? "initiator" : "challenged");

/** The visits of a leg the first 9 average counts: its first three (nine darts). */
export const FIRST_NINE_VISITS = 3;

/** Which of the 100+ / 140+ / 180 counters a scoring visit adds to. A bust scores 0, so counts towards none. */
export function bucket(score: number): "oneHundredAndEightyCount" | "oneHundredAndFortyCount" | "oneHundredCount" | null {
  if (score === 180) return "oneHundredAndEightyCount";
  if (score >= 140) return "oneHundredAndFortyCount";
  if (score >= 100) return "oneHundredCount";
  return null;
}

/**
 * The match after `player` throws a visit: darts, totals (and first 9 totals, in the leg's first three visits),
 * 100+/140+/180 counts, the visit in the leg's history and
 * whose turn it is. A checkout also wins the leg (legs won, best leg, highest checkout), records the finished leg in
 * `legs` for the match history, and passes the next leg's throw to the other player. It doesn't complete the match or
 * clear the leg: the caller does that.
 */
export function applyVisit(match: MatchData, player: VisitPlayer, outcome: VisitOutcome): MatchData {
  const key = stateKey(player);
  const before = match[key];
  const roundIndex = before.scores.length + 1;
  const scored = outcome.kind === "bust" ? 0 : outcome.score;
  const darts = outcome.kind === "checkout" ? outcome.darts : 3;

  const after: UserMatchState = {
    ...before,
    totalMatchDartsThrown: before.totalMatchDartsThrown + darts,
    totalMatchScore: before.totalMatchScore + scored,
    dartsAtDouble: before.dartsAtDouble + outcome.dartsAtDouble,
  };
  if (before.scores.length < FIRST_NINE_VISITS) {
    after.firstNineDartsThrown += darts;
    after.firstNineScore += scored;
  }
  const counter = bucket(scored);
  if (counter) after[counter] += 1;

  if (outcome.kind === "checkout") {
    after.legsWon += 1;
    after.doublesHit += 1;
    after.bestLeg = bestLegAfter(before.bestLeg, before.scores.length * 3 + outcome.darts);
    after.highestCheckout = Math.max(before.highestCheckout, outcome.score);
    after.scores = [
      ...before.scores,
      { roundScore: outcome.score, roundIndex, winningScore: true, userSubject: SUBJECT[player], dartsAtDouble: outcome.dartsAtDouble },
    ];
    const played = { ...match, [key]: after };
    const starter: VisitPlayer = match.currentLegStarterPlayerSubject === SUBJECT.player1 ? "player1" : "player2";
    const leg: Leg = {
      starter: legSide(starter),
      winner: legSide(player),
      checkoutDarts: outcome.darts,
      initiator: played.initiatorUserMatchState.scores.map((visit) => visit.roundScore),
      challenged: played.challengedUserMatchState.scores.map((visit) => visit.roundScore),
      dartsAtDouble: {
        initiator: sumDartsAtDouble(played.initiatorUserMatchState.scores),
        challenged: sumDartsAtDouble(played.challengedUserMatchState.scores),
      },
    };
    const nextStarter = SUBJECT[other(starter)];
    return { ...played, legs: [...match.legs, leg], currentLegStarterPlayerSubject: nextStarter, currentTurnPlayerSubject: nextStarter };
  }

  after.scores = [
    ...before.scores,
    { roundScore: scored, roundIndex, winningScore: false, userSubject: before.subject, dartsAtDouble: outcome.dartsAtDouble },
  ];
  return { ...match, [key]: after, currentTurnPlayerSubject: SUBJECT[other(player)] };
}

const sumDartsAtDouble = (visits: readonly RoundScore[]) => visits.reduce((sum, visit) => sum + visit.dartsAtDouble, 0);

/** Whether a dart has been thrown in the match: once it has, who throws first is settled (it alternates each leg). */
export function hasMatchBegun(match: MatchData): boolean {
  return legsPlayed(match) > 0 || throwsInCurrentLeg(match) > 0;
}

/** The match with `player` throwing first, while it hasn't begun; once it has, the match as it is. */
export function withFirstThrower(match: MatchData, player: VisitPlayer): MatchData {
  if (hasMatchBegun(match)) return match;
  return { ...match, currentLegStarterPlayerSubject: SUBJECT[player], currentTurnPlayerSubject: SUBJECT[player] };
}

/** Whether the match is won now that `player` has won a leg. */
export function hasWonMatch(match: MatchData, player: VisitPlayer): boolean {
  return match[stateKey(player)].legsWon >= Math.ceil(match.totalLegs / 2);
}

/**
 * What a score typed in by the marker means, with `left` to go before the visit:
 * - "score": the leg goes on;
 * - "bust": below 0, or left on 1;
 * - "checkout": reaches 0 from a score that can be finished in one visit (the darts used are asked for next);
 * - "no-checkout": reaches 0 from a score that can't be (over 170, or a bogey number like 169): a bust.
 */
export function judgeEntry(left: number, score: number): "score" | "bust" | "checkout" | "no-checkout" {
  const after = left - score;
  if (after < 0 || after === 1) return "bust";
  if (after > 0) return "score";
  return dartsToFinish(left) === undefined ? "no-checkout" : "checkout";
}

/** The darts a checkout of `score` could have used: from the fewest that can finish it up to 3 (a miss still counts). */
export function checkoutDartCounts(score: number): number[] {
  const fewest = dartsToFinish(score);
  // Stryker disable next-line ConditionalExpression: without the check, no count is >= undefined, so [] all the same.
  return fewest === undefined ? [] : [1, 2, 3].filter((darts) => darts >= fewest);
}

/** The three-dart average of `score` scored with `darts` darts; 0 before any dart is thrown. */
export function threeDartAverage(score: number, darts: number): number {
  return darts > 0 ? (score / darts) * 3 : 0;
}
