import { matchIndexOf } from "@/lib/board-device";
import type { MatchData, RoundScore } from "@/lib/types";

/*
 * A board's visits for its viewers (spec: tournament-live-viewing, D5, D12): after each visit, or a correction, the
 * device sends the leg under way, whole. Only for a tournament with live viewing. Nothing is stored or owed: a send
 * that fails is dropped, and the next one carries everything anyway.
 */

export interface Visit {
  score: number;
  dartsAtDouble: number;
}

/** PUT /board/matches/{matchIndex}/visits. */
export interface VisitsBody {
  attempt: number;
  legs: { top: number; bottom: number };
  seq: number;
  starter: "top" | "bottom";
  visits: { top: Visit[]; bottom: Visit[] };
}

const visitOf = ({ roundScore, dartsAtDouble }: RoundScore): Visit => ({ score: roundScore, dartsAtDouble });

/**
 * The leg under way in the scorer's match (its player 1 is the board's top), or undefined if there's nothing to send:
 * no visit yet, or a leg just won, which the leg-end save sends instead.
 */
export function currentLegOf(match: MatchData): Omit<VisitsBody, "seq"> | undefined {
  const top = match.initiatorUserMatchState;
  const bottom = match.challengedUserMatchState;
  const visits = [...top.scores, ...bottom.scores];
  if (match.matchStatus === "COMPLETED" || visits.length === 0 || visits.some((visit) => visit.winningScore)) return undefined;
  return {
    // A board's match is "<tournamentId>:<index>:<attempt>".
    attempt: Number(match.matchId.split(":")[2]),
    legs: { top: top.legsWon, bottom: bottom.legsWon },
    starter: match.currentLegStarterPlayerSubject === "user1_subject" ? "top" : "bottom",
    visits: { top: top.scores.map(visitOf), bottom: bottom.scores.map(visitOf) },
  };
}

export interface VisitSender {
  /** The match has changed: its leg is sent, unless it's the same as the last one offered. */
  offer(match: MatchData): void;
  /** Resolves once nothing is being sent. */
  settled(): Promise<void>;
  /**
   * The board has kept a send up to `seq`, maybe from another device whose clock is ahead: the next send goes above it,
   * or the board would refuse it as older (D18).
   */
  follow(seq: number): void;
}

/**
 * Sends one leg at a time. A change made while one is on its way waits, and is replaced by any newer one, so a slow
 * connection sends fewer, never older. `seq` is the time, so it goes on going up after a refresh too, and is never
 * the same twice.
 */
export function createVisitSender(
  send: (matchIndex: string, body: VisitsBody) => Promise<unknown>,
  now: () => number = Date.now,
): VisitSender {
  let lastOffered = "";
  let lastSeq = 0;
  let waiting: { matchIndex: string; body: VisitsBody } | undefined;
  let sending: Promise<void> | undefined;

  const sendWaiting = async () => {
    while (waiting !== undefined) {
      const next = waiting;
      waiting = undefined;
      try {
        await send(next.matchIndex, next.body);
      } catch (error) {
        // Dropped, as one the server refuses is: the next carries everything.
        console.error("Couldn't send the leg's visits", error);
      }
    }
    sending = undefined;
  };

  return {
    offer(match) {
      const leg = currentLegOf(match);
      if (leg === undefined) return;
      const offered = `${match.matchId} ${JSON.stringify(leg)}`;
      if (offered === lastOffered) return;
      lastOffered = offered;
      lastSeq = Math.max(now(), lastSeq + 1);
      waiting = { matchIndex: matchIndexOf(match.matchId), body: { ...leg, seq: lastSeq } };
      sending ??= sendWaiting();
    },
    settled: async () => {
      await sending;
    },
    follow(seq) {
      lastSeq = Math.max(lastSeq, seq);
    },
  };
}
