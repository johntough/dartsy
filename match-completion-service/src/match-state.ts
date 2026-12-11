import { z } from 'zod';

/*
 * The completed-match message match-engine publishes (its MatchState, serialised by Jackson).
 *
 * Only the fields this function uses are declared. Parsing is as lenient as the Java service's Jackson setup was:
 * - unknown keys are dropped (zod's default for objects), so "location", "scores" and future fields are ignored;
 * - a missing or null number reads as 0, as Jackson does for a Java int;
 * - an unknown gameMode or matchStatus fails, as Jackson does for an enum, so the message is retried and then
 *   dead-lettered.
 */

/** A Java int: missing or null becomes 0; anything else must be an integer. */
const javaInt = z.preprocess((value) => value ?? 0, z.number().int());

export const GameModeSchema = z.enum(['LOCAL', 'AI', 'REMOTE']);
export const MatchStatusSchema = z.enum(['REQUESTED', 'IN_PROGRESS', 'ABANDONED', 'COMPLETED']);

const playerFields = {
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
};

const InitiatorSchema = z.object({ subject: z.string(), ...playerFields });

/**
 * For LOCAL and AI matches the challenged player's subject is a placeholder from the UI ("user2_subject",
 * "AI Opponent") that nothing reads, so null is accepted here. A REMOTE match needs it (see persistMatchStats).
 */
const ChallengedSchema = z.object({ subject: z.string().nullable(), ...playerFields });

export const MatchStateSchema = z.object({
  // Only logged, so a missing one isn't an error (Jackson left it null).
  matchId: z.string().nullish(),
  // Never read: an unknown value fails (enum), a missing one doesn't (Jackson left it null).
  matchStatus: MatchStatusSchema.nullish(),
  gameMode: GameModeSchema,
  initialStartingScore: javaInt,
  initiatorUserMatchState: InitiatorSchema,
  challengedUserMatchState: ChallengedSchema,
});

export type GameMode = z.infer<typeof GameModeSchema>;
export type MatchState = z.infer<typeof MatchStateSchema>;
export type UserMatchState = z.infer<typeof ChallengedSchema>;
