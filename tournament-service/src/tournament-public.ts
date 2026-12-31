import { notFound } from '@dartsy/shared/http';
import { LegSchema } from '@dartsy/shared/match-state';
import { z } from 'zod';
import type { StoredTournament } from './tournament-bracket';
import { type GroupTournament, hasGroups } from './tournament-matches';

/*
 * What someone who isn't signed in is shown of a tournament with groups (spec: group-tournaments, D30, D31). Everything
 * they get is parsed by one of these schemas, which drop any field not listed, however deep: nothing added to a
 * tournament is public until it's added here. Nobody who runs it is named, no account's subject is in it, and nothing
 * about its boards' devices.
 */

/**
 * A tournament that anyone may see, or a 404: the same one for a tournament that's private, not drawn yet or unknown, so
 * that nobody can tell that a private one exists.
 */
export function requirePublic(tournamentId: string, tournament: StoredTournament | undefined): GroupTournament {
  if (tournament === undefined || !hasGroups(tournament) || tournament.isPublic !== true || tournament.status === 'upcoming') {
    throw notFound(`No public tournament ${tournamentId}`);
  }
  return tournament;
}

const LegsSchema = z.object({ top: z.number(), bottom: z.number() });
const PublicResultSchema = z.union([LegsSchema, z.object({ walkover: z.enum(['top', 'bottom']) })]);
const PublicSeatSchema = z.object({ seat: z.number(), name: z.string() });

const PublicMatchSchema = z.object({
  index: z.number(),
  top: z.string().nullable(),
  bottom: z.string().nullable(),
  result: PublicResultSchema.nullable(),
  winner: z.enum(['top', 'bottom']).nullable(),
  state: z.enum(['bye', 'waiting', 'ready', 'played', 'void']),
  schedule: z
    .discriminatedUnion('state', [
      z.object({ state: z.literal('waiting'), board: z.number() }),
      z.object({ state: z.literal('live'), board: z.number(), legs: LegsSchema.optional() }),
      z.object({ state: z.literal('held') }),
    ])
    .nullable(),
  corrected: z.boolean(),
  hasStats: z.boolean(),
  marker: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('player'), ...PublicSeatSchema.shape }),
      z.object({ kind: z.literal('volunteer') }),
      z.object({ kind: z.literal('needed') }),
      z.object({ kind: z.literal('loserOf'), round: z.string() }),
    ])
    .nullable(),
});

/** GET /public/tournaments/{tournamentId}. */
export const PublicTournamentSchema = z.object({
  tournamentId: z.string(),
  name: z.string(),
  venueName: z.string(),
  startsAt: z.string(),
  playerCount: z.number(),
  status: z.enum(['inProgress', 'complete']),
  champion: z.string().nullable(),
  version: z.number(),
  rounds: z.array(z.object({ name: z.string(), bestOf: z.number(), matches: z.array(PublicMatchSchema) })),
  groupStage: z.object({
    groupCount: z.number(),
    advancing: z.number(),
    bestOf: z.number(),
    groups: z.array(
      z.object({
        name: z.string(),
        table: z.array(
          z.object({
            ...PublicSeatSchema.shape,
            position: z.number(),
            isShared: z.boolean(),
            won: z.number(),
            lost: z.number(),
            legDifference: z.number(),
            points: z.number(),
            average: z.number().nullable(),
            isByBull: z.boolean(),
            isThrough: z.boolean(),
          }),
        ),
        removed: z.array(PublicSeatSchema),
        matches: z.array(PublicMatchSchema),
        level: z.array(z.array(z.number())),
        byAverage: z.array(z.array(z.number())),
        finished: z.array(z.number()),
        next: z.number().nullable(),
      }),
    ),
  }),
  scoring: z.object({ startingScore: z.number(), boardCount: z.number(), liveViewing: z.boolean() }),
});

export type PublicTournament = z.infer<typeof PublicTournamentSchema>;

const PublicPlayerSchema = z.object({
  name: z.string(),
  location: z.null(),
  legsWon: z.number(),
  highestCheckout: z.number(),
  bestLeg: z.number(),
  oneHundredAndEightyCount: z.number(),
  oneHundredAndFortyCount: z.number(),
  oneHundredCount: z.number(),
  totalMatchScore: z.number(),
  totalMatchDartsThrown: z.number(),
  firstNineScore: z.number(),
  firstNineDartsThrown: z.number(),
});

/** GET /public/tournaments/{tournamentId}/matches/{matchIndex}/stats. */
export const PublicMatchDetailSchema = z.object({
  matchId: z.string(),
  completedAt: z.string(),
  initialStartingScore: z.number(),
  totalLegs: z.number(),
  won: z.boolean(),
  opponentIsBot: z.literal(false),
  player: PublicPlayerSchema,
  opponent: PublicPlayerSchema,
  legs: z.array(
    z.object({
      starter: LegSchema.shape.starter,
      winner: LegSchema.shape.winner,
      checkoutDarts: z.number(),
      initiator: z.array(z.number()),
      challenged: z.array(z.number()),
      dartsAtDouble: z.object({ initiator: z.number(), challenged: z.number() }).optional(),
    }),
  ),
});

export type PublicMatchDetail = z.infer<typeof PublicMatchDetailSchema>;

/** GET /public/tournaments/{tournamentId}/champion. */
export const PublicChampionSchema = z.object({
  name: z.string(),
  legsWon: z.number(),
  legsLost: z.number(),
  run: z.array(
    z.object({
      matchIndex: z.number(),
      round: z.string(),
      opponent: z.string(),
      legs: z.object({ won: z.number(), lost: z.number() }).nullable(),
      hasStats: z.boolean(),
      isLost: z.literal(true).optional(),
      totals: z.object({ score: z.number(), darts: z.number() }).optional(),
    }),
  ),
  stats: z
    .object({
      matchesCounted: z.number(),
      highestCheckout: z.number(),
      bestLeg: z.number(),
      oneHundredAndEightyCount: z.number(),
      oneHundredAndFortyCount: z.number(),
      oneHundredCount: z.number(),
      totalMatchScore: z.number(),
      totalMatchDartsThrown: z.number(),
      firstNineScore: z.number(),
      firstNineDartsThrown: z.number(),
      dartsAtDouble: z.number(),
      doublesHit: z.number(),
    })
    .nullable(),
});

export type PublicChampion = z.infer<typeof PublicChampionSchema>;
