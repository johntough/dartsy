import { z } from "@/lib/zod";
import { MatchSchema, normaliseRestored } from "@/lib/match-storage";
import { type Marker, MarkerSchema } from "@/lib/tournament";
import type { MatchData } from "@/lib/types";
import { applyVisit } from "@/lib/visit";

/*
 * A device paired to a tournament's board (spec: tournament-board-scoring, D4, D7, D18): what it keeps in the browser,
 * and reading what tournament-service tells it. Nothing here knows of sign-in: the token is the device's whole identity.
 */

export const BOARD_TOKEN_KEY = "dartsy.board";

/** The match a board is scoring is kept apart from Play mode's, so one device can have both. */
export const BOARD_MATCH_KEY = "dartsy.board.match";

export interface TokenStore {
  load(): string | undefined;
  save(token: string): void;
  /** Forgets the token, unless another tab has put a newer one in its place. */
  clear(token: string): void;
}

/**
 * The device's token in localStorage, with a copy in memory for when storage can't be used: the board then works until
 * the page is closed. The token is never logged.
 */
export function createTokenStore(storage: () => Storage): TokenStore {
  let copy: string | undefined;
  const load = () => {
    try {
      return storage().getItem(BOARD_TOKEN_KEY) ?? copy;
    } catch {
      return copy;
    }
  };
  return {
    load,
    save(token) {
      copy = token;
      try {
        storage().setItem(BOARD_TOKEN_KEY, token);
      } catch (error) {
        console.error("Could not store the board's token", error);
      }
    },
    clear(token) {
      if (copy === token) copy = undefined;
      if (load() !== token) return;
      try {
        storage().removeItem(BOARD_TOKEN_KEY);
      } catch (error) {
        console.error("Could not remove the board's token", error);
      }
    },
  };
}

/**
 * Which board a token is for: "<tournamentId>.<board>". Whose matches the device keeps, so a match outlives its token
 * being replaced by another for the same board.
 */
export function boardOf(token: string): string {
  return token.slice(0, token.lastIndexOf("."));
}

/** The board's number, from its token. */
export function boardNumber(token: string): string {
  return token.split(".")[1] ?? "";
}

/** What a board shows of its match before it starts. */
export const BoardMatchSchema = z.object({
  matchIndex: z.number(),
  top: z.string(),
  bottom: z.string(),
  round: z.string(),
  bestOf: z.number(),
  startingScore: z.number(),
});

export type BoardMatch = z.infer<typeof BoardMatchSchema>;

/** Who marks a board's match, and the match after it, in a tournament with groups (spec: group-tournaments, D46). */
const calls = {
  marker: MarkerSchema.nullable().optional(),
  upNext: z.object({ top: z.string(), bottom: z.string(), marker: MarkerSchema.nullable() }).nullable().optional(),
};

export interface BoardCalls {
  marker?: Marker | null | undefined;
  upNext?: { top: string; bottom: string; marker: Marker | null } | null | undefined;
}

const VisitSchema = z.object({ score: z.number(), dartsAtDouble: z.number() });

/**
 * The leg under way, as a board last sent it: each side's visits, and who threw first (spec: tournament-live-viewing,
 * D5). What a viewer watches (live-match.ts), and what a device carries on from (D18).
 */
export const CurrentLegSchema = z.object({
  starter: z.enum(["top", "bottom"]),
  visits: z.object({ top: z.array(VisitSchema), bottom: z.array(VisitSchema) }),
});

export type CurrentLeg = z.infer<typeof CurrentLegSchema>;

/** `liveViewing`: each visit is sent as well, for viewers (spec: tournament-live-viewing, D12). */
const about = { tournamentName: z.string(), board: z.number(), liveViewing: z.boolean() };

const BoardViewSchema = z.discriminatedUnion("state", [
  z.object({ ...about, ...calls, state: z.literal("next"), match: BoardMatchSchema }),
  z.object({
    ...about,
    state: z.literal("live"),
    match: BoardMatchSchema,
    matchState: MatchSchema,
    currentLeg: CurrentLegSchema.extend({ seq: z.number() }).optional(),
  }),
  z.object({ ...about, state: z.enum(["waiting", "allComplete", "closed", "notDrawn"]) }),
]);

/**
 * A live match's `matchState` is the leg under way too, when the board kept it (D18), and `seq` is the last one the
 * board kept, which the device's next send must be above: 0 if none.
 */
export type BoardView = { tournamentName: string; board: number; liveViewing: boolean } & (
  | ({ state: "next"; match: BoardMatch } & BoardCalls)
  | { state: "live"; match: BoardMatch; matchState: MatchData; seq: number }
  | { state: "waiting" | "allComplete" | "closed" | "notDrawn" }
);

/** GET /board and POST /board/matches/{index}/start, its match ready for the scorer. Throws if the body isn't one. */
export function readBoardView(json: unknown): BoardView {
  const view = BoardViewSchema.parse(json);
  if (view.state !== "live") return view;
  const { currentLeg, ...live } = view;
  const asOfLastLeg = normaliseRestored(toScorer(view.matchState as MatchData));
  const matchState = currentLeg === undefined ? asOfLastLeg : withCurrentLeg(asOfLastLeg, currentLeg);
  return { ...live, matchState, seq: currentLeg?.seq ?? 0 };
}

/**
 * The scorer's match with the leg under way played onto it, each side's visits in turn from the one who threw first:
 * the inverse of the board's currentLegOf (board-visits.ts). A leg whose first thrower isn't the match's isn't from
 * this point of it, and is left out.
 */
export function withCurrentLeg(match: MatchData, currentLeg: CurrentLeg): MatchData {
  const starter = currentLeg.starter === "top" ? "player1" : "player2";
  const subject = starter === "player1" ? "user1_subject" : "user2_subject";
  if (match.currentLegStarterPlayerSubject !== subject) return match;
  const order = [
    [starter, currentLeg.visits[currentLeg.starter]],
    [starter === "player1" ? "player2" : "player1", currentLeg.visits[currentLeg.starter === "top" ? "bottom" : "top"]],
  ] as const;
  const turns = Math.max(order[0][1].length, order[1][1].length);
  let played = match;
  for (const turn of Array.from({ length: turns }, (_, index) => index)) {
    for (const [player, visits] of order) {
      const visit = visits[turn];
      if (visit !== undefined) played = applyVisit(played, player, { kind: "score", score: visit.score, dartsAtDouble: visit.dartsAtDouble });
    }
  }
  return played;
}

/** POST /boards/pair. Throws if the body has no token. */
export function readToken(json: unknown): string {
  return z.object({ token: z.string().min(1) }).parse(json).token;
}

/** How the scorer names whose turn it is, and how a board's match does. */
const TURNS = [
  ["user1_subject", "top"],
  ["user2_subject", "bottom"],
] as const;

const withTurns = (match: MatchData, rename: (turn: string) => string): MatchData => ({
  ...match,
  currentLegStarterPlayerSubject: rename(match.currentLegStarterPlayerSubject),
  currentTurnPlayerSubject: rename(match.currentTurnPlayerSubject),
});

/** A board's match as the scorer has it. */
export function toScorer(match: MatchData): MatchData {
  return withTurns(match, (turn) => TURNS.find(([, side]) => side === turn)?.[0] ?? turn);
}

/** The scorer's match as tournament-service keeps it. */
export function toBoard(match: MatchData): MatchData {
  return withTurns(match, (turn) => TURNS.find(([player]) => player === turn)?.[1] ?? turn);
}

/** Which match of the tournament this is: a board's match is "<tournamentId>:<index>:<attempt>". */
export function matchIndexOf(matchId: string): string {
  return matchId.split(":")[1] ?? "";
}

/** How often a board that isn't being scored on asks what's next. */
export const BOARD_POLL_MS = 10_000;
/** Before the draw, which may be days away. */
export const UNDRAWN_POLL_MS = 60_000;

export function pollMs(view: BoardView | undefined): number {
  return view?.state === "notDrawn" ? UNDRAWN_POLL_MS : BOARD_POLL_MS;
}
