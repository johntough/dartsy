import { z } from 'zod';

/*
 * Request bodies and the stored match, parsed as leniently as the Java service's Jackson setup did (D8):
 * - unknown keys are dropped (zod's default for objects), so the UI's extra keys, such as "aiLevel" from builds
 *   before the AI opponent was removed, are ignored;
 * - a missing or null number reads as 0 and a missing or null boolean as false, as Jackson does for a Java int or
 *   boolean. This matters: the UI sends bestLeg as null until the player wins a leg;
 * - a missing or null string stays null, as Jackson leaves a Java String;
 * - an unknown enum value fails, as Jackson does for an enum, and the request gets a 400.
 *
 * Keys are declared in the Java classes' field order, so the JSON written back (restore, the stored state, the
 * SQS message) has the same shape and order as before.
 */

/** A Java int: missing or null becomes 0; anything else must be an integer. */
const javaInt = z.preprocess((value) => value ?? 0, z.number().int());

/** A Java boolean: missing or null becomes false. */
const javaBoolean = z.preprocess((value) => value ?? false, z.boolean());

/** A Java String: missing becomes null. */
const javaString = z.preprocess((value) => value ?? null, z.string().nullable());

/** Only local matches remain (D2): the field stays so the stored JSON and the SQS message keep their shape. */
export const GameModeSchema = z.enum(['LOCAL']);

/** REQUESTED and ABANDONED went with remote play. */
export const MatchStatusSchema = z.enum(['IN_PROGRESS', 'COMPLETED']);

export const ScoreEntrySchema = z.object({
  userSubject: javaString,
  roundIndex: javaInt,
  roundScore: javaInt,
  winningScore: javaBoolean,
});

export const UserMatchStateSchema = z.object({
  subject: javaString,
  name: javaString,
  location: javaString,
  highestCheckout: javaInt,
  bestLeg: javaInt,
  oneHundredAndEightyCount: javaInt,
  oneHundredAndFortyCount: javaInt,
  oneHundredCount: javaInt,
  legsWon: javaInt,
  totalMatchScore: javaInt,
  totalMatchDartsThrown: javaInt,
  // Running totals over the first three visits of every leg, for the first 9 average. A UI from before them sends
  // neither, read as 0.
  firstNineScore: javaInt,
  firstNineDartsThrown: javaInt,
  // The Java field started as an empty list; a missing or null list is read as empty rather than kept as null.
  scores: z.preprocess((value) => value ?? [], z.array(ScoreEntrySchema)),
});

/**
 * A match, as the UI sends it on every throw, as it's stored, and as restore and the SQS message return it.
 *
 * gameMode, matchStatus and both players are required. Jackson accepted them missing, but the Java service then
 * rejected such an update (gameMode, players: 400) or failed on it after saving (matchStatus: 500), so requiring them
 * turns the same requests into a 400 up front.
 */
export const MatchStateSchema = z.object({
  matchId: javaString,
  matchStatus: MatchStatusSchema,
  gameMode: GameModeSchema,
  initialStartingScore: javaInt,
  totalLegs: javaInt,
  currentLegStarterPlayerSubject: javaString,
  currentTurnPlayerSubject: javaString,
  initiatorUserMatchState: UserMatchStateSchema,
  challengedUserMatchState: UserMatchStateSchema,
});

/** POST /match/local/configure. initiatorUserSubject is read but never used: the initiator is always the caller. */
export const MatchConfigRequestSchema = z.object({
  initiatorUserSubject: javaString,
  initiatorUserName: javaString,
  initiatorUserLocation: javaString,
  challengedUserSubject: javaString,
  challengedUserName: javaString,
  challengedUserLocation: javaString,
  // The match is LOCAL whatever this says; only an unknown value (such as the removed "AI") is rejected.
  gameMode: GameModeSchema.nullish(),
  initialStartingScore: javaInt,
  totalLegs: javaInt,
  currentLegStarterPlayerSubject: javaString,
  currentTurnPlayerSubject: javaString,
});

/** PUT /user/me/profile: the only user fields a user can change about themselves. */
export const ProfileUpdateSchema = z.object({
  name: javaString,
  location: javaString,
});

/** Legs finished so far, by either player. Never goes down during a match. */
export function legsPlayed(match: MatchState): number {
  return match.initiatorUserMatchState.legsWon + match.challengedUserMatchState.legsWon;
}

export type GameMode = z.infer<typeof GameModeSchema>;
export type MatchStatus = z.infer<typeof MatchStatusSchema>;
export type ScoreEntry = z.infer<typeof ScoreEntrySchema>;
export type UserMatchState = z.infer<typeof UserMatchStateSchema>;
export type MatchState = z.infer<typeof MatchStateSchema>;
export type MatchConfigRequest = z.infer<typeof MatchConfigRequestSchema>;
export type ProfileUpdate = z.infer<typeof ProfileUpdateSchema>;
