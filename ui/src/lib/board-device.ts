import { z } from "@/lib/zod";
import { MatchSchema, normaliseRestored } from "@/lib/match-storage";
import type { MatchData } from "@/lib/types";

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

/** `liveViewing`: each visit is sent as well, for viewers (spec: tournament-live-viewing, D12). */
const about = { tournamentName: z.string(), board: z.number(), liveViewing: z.boolean() };

const BoardViewSchema = z.discriminatedUnion("state", [
  z.object({ ...about, state: z.literal("next"), match: BoardMatchSchema }),
  z.object({ ...about, state: z.literal("live"), match: BoardMatchSchema, matchState: MatchSchema }),
  z.object({ ...about, state: z.enum(["waiting", "allComplete", "closed", "notDrawn"]) }),
]);

export type BoardView = { tournamentName: string; board: number; liveViewing: boolean } & (
  | { state: "next"; match: BoardMatch }
  | { state: "live"; match: BoardMatch; matchState: MatchData }
  | { state: "waiting" | "allComplete" | "closed" | "notDrawn" }
);

/** GET /board and POST /board/matches/{index}/start, its match ready for the scorer. Throws if the body isn't one. */
export function readBoardView(json: unknown): BoardView {
  const view = BoardViewSchema.parse(json);
  if (view.state !== "live") return view;
  return { ...view, matchState: normaliseRestored(toScorer(view.matchState as MatchData)) };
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
