import { z } from 'zod';

/*
 * The completed-match message match-engine publishes (its MatchState, serialised by Jackson).
 *
 * Only the fields this function uses are declared. Parsing is as lenient as the Java service's Jackson setup was:
 * - unknown keys are dropped (zod's default for objects), so "scores" and future fields are ignored;
 * - a missing or null number reads as 0, as Jackson does for a Java int;
 * - an unknown gameMode or matchStatus fails, as Jackson does for an enum, so the message is retried and then
 *   dead-lettered.
 */

/** A Java int: missing or null becomes 0; anything else must be an integer. */
const javaInt = z.preprocess((value) => value ?? 0, z.number().int());

/** A Java String: missing becomes null. */
const javaString = z.preprocess((value) => value ?? null, z.string().nullable());

export const GameModeSchema = z.enum(['LOCAL', 'AI', 'REMOTE']);
export const MatchStatusSchema = z.enum(['REQUESTED', 'IN_PROGRESS', 'ABANDONED', 'COMPLETED']);

const playerFields = {
  // Kept in the match history (the names as they were when the match was played).
  name: javaString,
  location: javaString,
  legsWon: javaInt,
  highestCheckout: javaInt,
  bestLeg: javaInt,
  oneHundredCount: javaInt,
  oneHundredAndFortyCount: javaInt,
  oneHundredAndEightyCount: javaInt,
  totalMatchScore: javaInt,
  totalMatchDartsThrown: javaInt,
  // Running totals over the first three visits of every leg (the first 9 average). Missing (older UIs) reads as 0.
  firstNineScore: javaInt,
  firstNineDartsThrown: javaInt,
  // Running totals for the checkout %: darts thrown at a double, and the ones that won a leg. Missing (older UIs)
  // reads as 0.
  dartsAtDouble: javaInt,
  doublesHit: javaInt,
};

const InitiatorSchema = z.object({ subject: z.string(), ...playerFields });

/**
 * For LOCAL and AI matches the challenged player's subject is a placeholder from the UI ("user2_subject",
 * "AI Opponent") that nothing reads, so null is accepted here. A REMOTE match needs it (see persistMatchStats).
 */
const ChallengedSchema = z.object({ subject: z.string().nullable(), ...playerFields });

const LegSideSchema = z.enum(['initiator', 'challenged']);

/**
 * A finished leg, as the UI records it and match-engine checks it (match-engine/src/match-state.ts): who threw first,
 * who won, the darts the checkout used, and each player's visit scores in order. Kept in the match history as it is.
 */
const LegSchema = z.object({
  starter: LegSideSchema,
  winner: LegSideSchema,
  checkoutDarts: z.number().int(),
  initiator: z.array(z.number().int()),
  challenged: z.array(z.number().int()),
  // Each player's darts at a double in the leg. Absent from legs recorded before the checkout %.
  dartsAtDouble: z.object({ initiator: z.number().int(), challenged: z.number().int() }).optional(),
});

export const MatchStateSchema = z.object({
  // Only logged, so a missing one isn't an error (Jackson left it null).
  matchId: z.string().nullish(),
  // Never read: an unknown value fails (enum), a missing one doesn't (Jackson left it null).
  matchStatus: MatchStatusSchema.nullish(),
  gameMode: GameModeSchema,
  initialStartingScore: javaInt,
  totalLegs: javaInt,
  initiatorUserMatchState: InitiatorSchema,
  challengedUserMatchState: ChallengedSchema,
  // Missing from matches played on a UI from before the match history: kept with no legs.
  legs: z.preprocess((value) => value ?? [], z.array(LegSchema)),
});

export type GameMode = z.infer<typeof GameModeSchema>;
export type MatchState = z.infer<typeof MatchStateSchema>;
export type UserMatchState = z.infer<typeof ChallengedSchema>;
export type Leg = z.infer<typeof LegSchema>;
