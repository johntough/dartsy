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
export const javaInt = z.preprocess((value) => value ?? 0, z.number().int());

/** A Java boolean: missing or null becomes false. */
export const javaBoolean = z.preprocess((value) => value ?? false, z.boolean());

/** A Java String: missing becomes null. */
export const javaString = z.preprocess((value) => value ?? null, z.string().nullable());

/** Only local matches remain (D2): the field stays so the stored JSON and the SQS message keep their shape. */
export const GameModeSchema = z.enum(['LOCAL']);

/** REQUESTED and ABANDONED went with remote play. */
export const MatchStatusSchema = z.enum(['IN_PROGRESS', 'COMPLETED']);

export const ScoreEntrySchema = z.object({
  userSubject: javaString,
  roundIndex: javaInt,
  roundScore: javaInt,
  winningScore: javaBoolean,
  // Darts the player went for a double with in this visit (spec: checkout-percentage), 0–3. A UI from before it sends
  // none, read as 0.
  dartsAtDouble: javaInt,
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
  // Running totals for the checkout %: darts thrown at a double, and the ones that won a leg. A UI from before them
  // sends neither, read as 0.
  dartsAtDouble: javaInt,
  doublesHit: javaInt,
  // The Java field started as an empty list; a missing or null list is read as empty rather than kept as null.
  scores: z.preprocess((value) => value ?? [], z.array(ScoreEntrySchema)),
});

/** Which player of the match: the one who started it (the signed-in user) or their opponent. */
export const LegSideSchema = z.enum(['initiator', 'challenged']);

/**
 * A finished leg, as the UI records it when the leg is won (spec: game-history, D3): who threw first, who won, the darts
 * the checkout used, and each player's visit scores in order (a bust is 0). Strict, unlike the Java-era fields: only
 * UIs that know the shape send it, and match-rules.ts checks that the leg could have been played.
 */
export const LegSchema = z.object({
  starter: LegSideSchema,
  winner: LegSideSchema,
  checkoutDarts: z.number().int(),
  initiator: z.array(z.number().int()),
  challenged: z.array(z.number().int()),
  // Each player's darts at a double in the leg (spec: checkout-percentage). Absent from legs recorded by a UI from
  // before it, and from legs of a match that was in progress when it was released.
  dartsAtDouble: z.object({ initiator: z.number().int(), challenged: z.number().int() }).optional(),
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
  // The legs finished so far, oldest first, for the match history. A UI from before it sends none, read as empty.
  legs: z.preprocess((value) => value ?? [], z.array(LegSchema)),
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

/** PUT /user/me/tournamentEmails: whether they're emailed about tournaments they register for. */
export const TournamentEmailsSchema = z.object({ isOn: z.boolean() });

/** Legs finished so far, by either player. Never goes down during a match. */
export function legsPlayed(match: MatchState): number {
  return match.initiatorUserMatchState.legsWon + match.challengedUserMatchState.legsWon;
}

/** A player at the start of a match. */
export function newPlayer(subject: string | null, name: string | null, location: string | null): UserMatchState {
  return {
    subject,
    name,
    location,
    highestCheckout: 0,
    bestLeg: 0,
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
}

export type GameMode = z.infer<typeof GameModeSchema>;
export type MatchStatus = z.infer<typeof MatchStatusSchema>;
export type ScoreEntry = z.infer<typeof ScoreEntrySchema>;
export type LegSide = z.infer<typeof LegSideSchema>;
export type Leg = z.infer<typeof LegSchema>;
export type UserMatchState = z.infer<typeof UserMatchStateSchema>;
export type MatchState = z.infer<typeof MatchStateSchema>;
export type MatchConfigRequest = z.infer<typeof MatchConfigRequestSchema>;
export type ProfileUpdate = z.infer<typeof ProfileUpdateSchema>;
