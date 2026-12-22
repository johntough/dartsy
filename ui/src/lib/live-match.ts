import { z } from "@/lib/zod";
import { type BoardMatch, BoardMatchSchema, toScorer } from "@/lib/board-device";
import { MatchSchema, normaliseRestored } from "@/lib/match-storage";
import type { MatchData } from "@/lib/types";
import { applyVisit } from "@/lib/visit";

/*
 * A match of a tournament with live viewing, as a viewer watches it (spec: tournament-live-viewing, D7, D8, D13): read
 * from GET .../matches/{matchIndex}/live, kept up to date by the events its board's saves publish, and turned into the
 * scorer's own match so the screen is the scorer's.
 */

const VisitSchema = z.object({ score: z.number(), dartsAtDouble: z.number() });

/** The leg under way, as the board last sent it: each side's visits, and who threw first. */
const CurrentLegSchema = z.object({
  starter: z.enum(["top", "bottom"]),
  visits: z.object({ top: z.array(VisitSchema), bottom: z.array(VisitSchema) }),
});

export type CurrentLeg = z.infer<typeof CurrentLegSchema>;

const LiveSchema = z.object({
  state: z.literal("live"),
  board: z.number(),
  match: BoardMatchSchema,
  attempt: z.number(),
  legsPlayed: z.number(),
  seq: z.number(),
  matchState: MatchSchema,
  currentLeg: CurrentLegSchema.nullable(),
});

const LiveMatchSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("pending"), board: z.null(), match: BoardMatchSchema.nullable() }),
  z.object({ state: z.literal("waiting"), board: z.number(), match: BoardMatchSchema }),
  LiveSchema,
  z.object({ state: z.literal("complete"), board: z.null(), match: BoardMatchSchema, matchState: MatchSchema.nullable() }),
]);

/** A match being played: `matchState` as of its last leg, as its board saved it, and the leg under way. */
export type LiveMatch = { state: "live"; board: number; match: BoardMatch; attempt: number; legsPlayed: number; seq: number; matchState: MatchData; currentLeg: CurrentLeg | null };

/**
 * What a viewer sees. "pending": not on a board yet (`match` is null until both players are known). "stopped": the
 * organiser abandoned the attempt being watched; it may be started again.
 */
export type Watched =
  | { state: "pending"; board: null; match: BoardMatch | null }
  | { state: "waiting"; board: number; match: BoardMatch }
  | LiveMatch
  | { state: "complete"; board: null; match: BoardMatch; matchState: MatchData | null }
  | { state: "stopped"; board: number; match: BoardMatch; attempt: number };

/** GET .../matches/{matchIndex}/live. Throws if the body isn't one. */
export function readLiveMatch(json: unknown): Watched {
  return LiveMatchSchema.parse(json) as Watched;
}

const LegEndSchema = (type: "started" | "leg" | "complete") =>
  z.object({ type: z.literal(type), attempt: z.number(), legsPlayed: z.number(), seq: z.literal(0), matchState: MatchSchema });

const LiveEventSchema = z.discriminatedUnion("type", [
  LegEndSchema("started"),
  LegEndSchema("leg"),
  LegEndSchema("complete"),
  z.object({ type: z.literal("visit"), attempt: z.number(), legsPlayed: z.number(), seq: z.number(), currentLeg: CurrentLegSchema }),
  z.object({ type: z.literal("stopped"), attempt: z.number() }),
]);

export type LiveEvent =
  | { type: "started" | "leg" | "complete"; attempt: number; legsPlayed: number; seq: 0; matchState: MatchData }
  | { type: "visit"; attempt: number; legsPlayed: number; seq: number; currentLeg: CurrentLeg }
  | { type: "stopped"; attempt: number };

/** An event from the match's channel, or undefined for one this UI doesn't know: it's ignored. */
export function readLiveEvent(json: unknown): LiveEvent | undefined {
  const parsed = LiveEventSchema.safeParse(json);
  return parsed.success ? (parsed.data as LiveEvent) : undefined;
}

/** What an event does to what's watched: `refetch` when it shows something was missed, so the snapshot is read again. */
export interface Applied {
  watched: Watched;
  refetch: boolean;
}

/**
 * Applies an event in the order the board's saves make (D7): by attempt, then legs played, then the visit's seq. One
 * not newer than what's shown is dropped; one that skips ahead of it reads the snapshot again. Only a live match is
 * changed by its events: anything else is read again, as an event can't say which board a match went to.
 */
export function applyEvent(watched: Watched, event: LiveEvent): Applied {
  const unchanged = { watched, refetch: false };
  if (watched.state === "complete") return unchanged;
  // A stopped match is only of interest again when it's started afresh.
  if (watched.state === "stopped") return { watched, refetch: event.attempt > watched.attempt };
  if (watched.state !== "live") return { watched, refetch: true };
  if (event.attempt < watched.attempt) return unchanged;
  if (event.attempt > watched.attempt) return { watched, refetch: true };
  switch (event.type) {
    case "started":
      return unchanged;
    case "stopped":
      return { watched: { state: "stopped", board: watched.board, match: watched.match, attempt: watched.attempt }, refetch: false };
    case "complete":
      return { watched: { state: "complete", board: null, match: watched.match, matchState: event.matchState }, refetch: false };
    case "leg":
      if (event.legsPlayed <= watched.legsPlayed) return unchanged;
      return {
        watched: { ...watched, legsPlayed: event.legsPlayed, seq: 0, matchState: event.matchState, currentLeg: null },
        refetch: false,
      };
    case "visit":
      if (event.legsPlayed > watched.legsPlayed) return { watched, refetch: true };
      if (event.legsPlayed < watched.legsPlayed || event.seq <= watched.seq) return unchanged;
      return { watched: { ...watched, seq: event.seq, currentLeg: event.currentLeg }, refetch: false };
  }
}

/**
 * The scorer's match for a live one: its last leg's state, with the leg under way played on it visit by visit, the
 * starter first, so the scoreboard, history and stats are what the board's own scorer shows. A leg that doesn't
 * start with the match's next starter is from elsewhere, and is left out.
 */
export function liveMatchData({ matchState, currentLeg }: Pick<LiveMatch, "matchState" | "currentLeg">): MatchData {
  let match = normaliseRestored(toScorer(matchState));
  if (currentLeg === null) return match;
  const starter = currentLeg.starter === "top" ? "player1" : "player2";
  const subject = starter === "player1" ? "user1_subject" : "user2_subject";
  if (match.currentLegStarterPlayerSubject !== subject) return match;
  const order = [
    [starter, currentLeg.visits[currentLeg.starter]],
    [starter === "player1" ? "player2" : "player1", currentLeg.visits[currentLeg.starter === "top" ? "bottom" : "top"]],
  ] as const;
  const turns = Math.max(order[0][1].length, order[1][1].length);
  for (const turn of Array.from({ length: turns }, (_, index) => index)) {
    for (const [player, visits] of order) {
      const visit = visits[turn];
      if (visit !== undefined) match = applyVisit(match, player, { kind: "score", score: visit.score, dartsAtDouble: visit.dartsAtDouble });
    }
  }
  return match;
}

/** The scorer's match for a finished one: its stats, with the last leg's visits cleared as the board saved it. */
export function completeMatchData(matchState: MatchData): MatchData {
  return normaliseRestored(toScorer(matchState));
}
