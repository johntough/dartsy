import { badRequest } from '@dartsy/shared/http';
import type { MatchState } from '@dartsy/shared/match-state';
import { z } from 'zod';
import { logger } from './config';
import type { BoardStatus, StoredTournament } from './tournament-bracket';

/*
 * Live viewing (spec: tournament-live-viewing): the leg a board is in the middle of, as its device sends it after each
 * visit (D5, D6), and what viewers are told as the match goes on (D7). Pure: board-service.ts stores and publishes.
 */

export type Side = 'top' | 'bottom';

/** One visit: its score (0 for a bust) and the darts thrown at a double in it. */
export interface Visit {
  score: number;
  dartsAtDouble: number;
}

/** The leg being played: who threw first and each side's visits so far, in order. No winning visit: that ends the leg. */
export interface CurrentLeg {
  starter: Side;
  visits: Record<Side, Visit[]>;
  /** Goes up with each change the device sends in this attempt, so an older one never replaces a newer one. */
  seq: number;
}

/**
 * The leg a board has under way in this attempt of this match, if it's from the point the match is at, `legs` won: the
 * two are stored apart, so either can be ahead. What a viewer starts from (D8), and what a device carries on from (D18).
 */
export function legUnderWay(
  live: BoardStatus['live'] | undefined,
  matchIndex: number,
  attempt: number,
  legs: { top: number; bottom: number },
): CurrentLeg | undefined {
  const isThisLeg =
    live?.matchIndex === matchIndex && live.attempt === attempt && live.legs.top === legs.top && live.legs.bottom === legs.bottom;
  return isThisLeg ? live.currentLeg : undefined;
}

/** More than any leg needs: 501 takes at least 9 darts, and a scorer rarely enters 30 visits a side. */
export const MAX_VISITS = 50;

/** Three-dart totals no darts can make, as the scorer refuses them. */
const IMPOSSIBLE = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);

const VisitSchema = z.strictObject({
  score: z.number().int().min(0).max(180),
  dartsAtDouble: z.number().int().min(0).max(3),
});

const LegsSchema = z.strictObject({ top: z.number().int().min(0), bottom: z.number().int().min(0) });

/** PUT /board/matches/{matchIndex}/visits (D5): the current leg, whole, so a correction needs nothing else. */
export const VisitsRequestSchema = z.strictObject({
  attempt: z.number().int(),
  /** The legs each side has won, as the device has them: the save is refused if the server's are different. */
  legs: LegsSchema,
  seq: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  starter: z.enum(['top', 'bottom']),
  visits: z.strictObject({
    top: z.array(VisitSchema).max(MAX_VISITS),
    bottom: z.array(VisitSchema).max(MAX_VISITS),
  }),
});

export type VisitsRequest = z.infer<typeof VisitsRequestSchema>;

/**
 * The checks the schema can't make (D6), so that a viewer is never shown a leg no darts could make. Only plausibility:
 * a visit is never a result, which still comes from the leg-end and final saves. A 400 if it fails.
 */
export function checkVisits({ starter, visits }: VisitsRequest, startingScore: number): void {
  const other: Side = starter === 'top' ? 'bottom' : 'top';
  const ahead = visits[starter].length - visits[other].length;
  if (ahead !== 0 && ahead !== 1) {
    throw badRequest(`${visits[starter].length} visits for the starter and ${visits[other].length} for the other side`);
  }
  for (const side of ['top', 'bottom'] as const) {
    const impossible = visits[side].find(({ score }) => IMPOSSIBLE.has(score));
    if (impossible !== undefined) throw badRequest(`No three darts score ${impossible.score}`);
    const left = startingScore - visits[side].reduce((sum, { score }) => sum + score, 0);
    // 0 is a checkout, which only a leg-end save brings; below 2 is a bust, which scores 0.
    if (left < 2) throw badRequest(`The ${side} side's visits leave ${left}`);
  }
}

/**
 * What viewers are told (D7), in order of (attempt, legs played, seq): a viewer drops anything not newer than what it
 * shows. `started`, `leg` and `complete` carry the match as stored, with seq 0; `visit`, the leg under way.
 */
export type LiveEvent =
  | { type: 'started' | 'leg' | 'complete'; attempt: number; legsPlayed: number; seq: 0; matchState: MatchState }
  | { type: 'visit'; attempt: number; legsPlayed: number; seq: number; currentLeg: Omit<CurrentLeg, 'seq'> }
  | { type: 'stopped'; attempt: number };

/** Where events about a match go: its channel, /live/<tournamentId>/<matchIndex> (D1). */
export interface LivePublisher {
  publish(tournamentId: string, matchIndex: number, event: LiveEvent): Promise<void>;
}

/** Until there's somewhere to publish to (D14): locally, and before the Event API is deployed. */
export const NO_LIVE_PUBLISHER: LivePublisher = { publish: async () => {} };

/**
 * Tells a tournament's viewers, if it has live viewing (D10), once what it says has been stored. Never fails what was
 * done: viewers catch up at the next event, or when they read the match again (D9).
 */
export async function announce(
  publisher: LivePublisher,
  tournament: StoredTournament,
  matchIndex: number,
  event: LiveEvent,
): Promise<void> {
  if (tournament.scoring?.liveViewing !== true) return;
  try {
    await publisher.publish(tournament.tournamentId, matchIndex, event);
  } catch (error) {
    logger.warn(`Couldn't tell the viewers of match ${matchIndex} of tournament ${tournament.tournamentId}`, {
      event: 'live_publish_failed',
      tournamentId: tournament.tournamentId,
      type: event.type,
      error,
    });
  }
}
