import { z } from "@/lib/zod";
import type { MatchData, UserMatchState } from "@/lib/types";

/*
 * The match in the browser (spec: browser-match-state-and-leg-end-saves). The browser copy is the working copy and is
 * written after every change; the server is saved only at the end of each leg. Pure functions: the hook does the
 * localStorage and network calls.
 */

export const MATCH_STORAGE_KEY = "dartsy.match";

/** The key before this change, holding only the match ID. Removed wherever it's found. */
export const LEGACY_MATCH_ID_KEY = "matchId";

const STORAGE_VERSION = 1;

export interface StoredMatch {
  version: typeof STORAGE_VERSION;
  /** The signed-in user's idpSubject: an entry is only ever restored for that user. */
  ownerSubject: string;
  match: MatchData;
  /** Legs played at the last successful server save. A save is owed while the match has more (see isSaveOwed). */
  savedLegs: number;
}

/*
 * The shape check guards against old or corrupt entries, not against values the server legitimately sends. Text that
 * comes from a profile or the server is nullable, as match-engine treats it: a new user has no location (and may have
 * no name) until they edit their profile.
 */
const text = z.string().nullable();

const RoundScoreSchema = z.object({
  userSubject: text,
  roundIndex: z.number(),
  roundScore: z.number(),
  winningScore: z.boolean(),
  // 0 for a visit stored before the checkout %.
  dartsAtDouble: z.number().default(0),
});

const UserMatchStateSchema = z.object({
  subject: text,
  name: text,
  location: text,
  highestCheckout: z.number(),
  bestLeg: z.number().nullable(),
  oneHundredAndEightyCount: z.number(),
  oneHundredAndFortyCount: z.number(),
  oneHundredCount: z.number(),
  legsWon: z.number(),
  totalMatchScore: z.number(),
  totalMatchDartsThrown: z.number(),
  // 0 for a match stored before the first 9 average (its earlier legs aren't counted). match-engine always sends them.
  firstNineScore: z.number().default(0),
  firstNineDartsThrown: z.number().default(0),
  // 0 for a match stored before the checkout % (its earlier legs aren't counted). match-engine always sends them.
  dartsAtDouble: z.number().default(0),
  doublesHit: z.number().default(0),
  scores: z.array(RoundScoreSchema),
});

const LegSideSchema = z.enum(["initiator", "challenged"]);

const LegSchema = z.object({
  starter: LegSideSchema,
  winner: LegSideSchema,
  checkoutDarts: z.number(),
  initiator: z.array(z.number()),
  challenged: z.array(z.number()),
  // Absent from a leg finished before the checkout %.
  dartsAtDouble: z.object({ initiator: z.number(), challenged: z.number() }).optional(),
});

/** A match as the UI holds it: in local storage, and as match-engine's restore returns it (match-responses.ts). */
export const MatchSchema = z.object({
  matchId: z.string().min(1),
  matchStatus: z.enum(["IN_PROGRESS", "COMPLETED"]),
  gameMode: z.literal("LOCAL"),
  initialStartingScore: z.number(),
  totalLegs: z.number(),
  currentLegStarterPlayerSubject: text,
  currentTurnPlayerSubject: text,
  initiatorUserMatchState: UserMatchStateSchema,
  challengedUserMatchState: UserMatchStateSchema,
  // None for a match stored before the match history (its earlier legs aren't kept). match-engine always sends them.
  legs: z.array(LegSchema).default([]),
});

const StoredMatchSchema = z.object({
  version: z.literal(STORAGE_VERSION),
  ownerSubject: z.string().min(1),
  savedLegs: z.number(),
  match: MatchSchema,
});

/**
 * The stored entry, if it's one this user may restore. Undefined for nothing stored, unreadable JSON, another version
 * or another user: the caller removes the entry in every one of those cases.
 */
export function readStoredMatch(raw: string | null, ownerSubject: string): StoredMatch | undefined {
  // Nothing stored parses as unreadable; no signed-in user ("") matches no entry, whose owner can't be empty.
  const result = StoredMatchSchema.safeParse(parseJson(raw ?? ""));
  if (!result.success || result.data.ownerSubject !== ownerSubject) return undefined;
  return result.data as StoredMatch;
}

export function storedMatchEntry(match: MatchData, ownerSubject: string, savedLegs: number): StoredMatch {
  return { version: STORAGE_VERSION, ownerSubject, match, savedLegs };
}

/** Legs finished so far, by either player. */
export function legsPlayed(match: MatchData): number {
  return match.initiatorUserMatchState.legsWon + match.challengedUserMatchState.legsWon;
}

/** Throws entered in the current leg, by either player. */
export function throwsInCurrentLeg(match: MatchData): number {
  return match.initiatorUserMatchState.scores.length + match.challengedUserMatchState.scores.length;
}

/**
 * Whichever copy of a match is further on: more legs played, then more throws in the current leg. A tie goes to the
 * first (the browser's copy, which is at least as fresh as the server's).
 */
export function furtherOn(first: MatchData, second: MatchData): MatchData {
  const legs = legsPlayed(second) - legsPlayed(first);
  const throws = throwsInCurrentLeg(second) - throwsInCurrentLeg(first);
  return legs > 0 || (legs === 0 && throws > 0) ? second : first;
}

/**
 * Whether the server hasn't seen the latest finished leg. This also covers the final save: winning the match finishes
 * a leg, so a completed match owes a save until it's accepted (after which the entry is removed).
 */
export function isSaveOwed(entry: StoredMatch): boolean {
  return legsPlayed(entry.match) > entry.savedLegs;
}

/**
 * A match as the UI should continue it after a refresh:
 * - if the last throw won a leg, both players' scores are cleared, so the next leg starts at the full score. The
 *   server does the same on save; the browser copy is stored in that state as the leg is won, before the next starts;
 * - a best leg of 0 or null means "none yet". The server stores the UI's null as 0, so both are read as null.
 */
export function normaliseRestored(match: MatchData): MatchData {
  const legJustWon = endsWithWinningScore(match.initiatorUserMatchState) || endsWithWinningScore(match.challengedUserMatchState);
  const normalisePlayer = (player: UserMatchState): UserMatchState => ({
    ...player,
    bestLeg: player.bestLeg || null,
    scores: legJustWon ? [] : [...player.scores],
  });
  return {
    ...match,
    initiatorUserMatchState: normalisePlayer(match.initiatorUserMatchState),
    challengedUserMatchState: normalisePlayer(match.challengedUserMatchState),
  };
}

/** A player's best leg (fewest darts) after winning a leg in `darts` darts. Null and 0 both mean "none yet". */
export function bestLegAfter(bestLeg: number | null, darts: number): number {
  return bestLeg ? Math.min(bestLeg, darts) : darts;
}

/**
 * The stored entry once `sent` has been saved, or rejected for good (retrying can't help): its legs are no longer
 * owed. `latest` is what's stored now, which may have moved on while the save was in flight. "remove" for a completed
 * match with nothing more owed; undefined when there's nothing to update (nothing stored, or another match).
 */
export function afterSave(latest: StoredMatch | undefined, sent: MatchData): StoredMatch | "remove" | undefined {
  if (latest === undefined || latest.match.matchId !== sent.matchId) return undefined;
  const savedLegs = Math.max(latest.savedLegs, legsPlayed(sent));
  if (latest.match.matchStatus === "COMPLETED" && legsPlayed(latest.match) <= savedLegs) return "remove";
  return { ...latest, savedLegs };
}

/** The server's copy of a match: "gone" for 403/404 (expired, or not this user's); "unavailable" if it couldn't be asked. */
export type ServerCopy = { kind: "found"; match: MatchData } | { kind: "gone" } | { kind: "unavailable" };

/**
 * How to continue an in-progress stored match after a refresh, given the server's copy:
 * - "discard" when the server's copy is gone (abandoned) or is further on and already completed (finished elsewhere);
 * - otherwise "continue" from whichever copy is further on, normalised. When that's the server's, `store` is the entry
 *   to store in its place (all its legs saved). When the server couldn't be asked, the browser's copy carries on and
 *   any owed save catches up later.
 */
export type RestorePlan = { kind: "discard" } | { kind: "continue"; match: MatchData; store?: StoredMatch };

export function planRestore(entry: StoredMatch, server: ServerCopy): RestorePlan {
  if (server.kind === "gone") return { kind: "discard" };
  if (server.kind === "unavailable" || furtherOn(entry.match, server.match) === entry.match) {
    return { kind: "continue", match: normaliseRestored(entry.match) };
  }
  if (server.match.matchStatus === "COMPLETED") return { kind: "discard" };
  return {
    kind: "continue",
    match: normaliseRestored(server.match),
    store: storedMatchEntry(server.match, entry.ownerSubject, legsPlayed(server.match)),
  };
}

/** The value `raw` holds as JSON, or undefined if it isn't JSON. */
function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  }
  // Stryker disable next-line BlockStatement: an empty catch returns undefined too.
  catch {
    return undefined;
  }
}

function endsWithWinningScore(player: UserMatchState): boolean {
  return player.scores.at(-1)?.winningScore === true;
}
