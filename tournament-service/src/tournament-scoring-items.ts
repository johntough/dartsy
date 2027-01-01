import { z } from 'zod';
import { MatchStateSchema } from '@dartsy/shared/match-state';
import type { BoardMatch } from './board-match';
import type { PairedBoard } from './board-service';
import type { BoardStatus } from './tournament-bracket';

/*
 * The items of dartsy-tournament-scoring (spec: tournament-board-scoring, D3), all under their tournament's ID: a
 * BOARD# item for each board, with its device and the match it's playing, and a MATCH# item for each match scored.
 *
 * And who helps to run what (spec: group-tournaments, D58): under ADMIN# and their account's subject, an item for each
 * tournament. It's only for finding them when the account is deleted: who can change a tournament is in its own item.
 *
 * In the same way, under REGISTRANT#, who registered for what (spec: tournament-registration, D35).
 */

export const BOARD_PREFIX = 'BOARD#';

export function boardKey(board: number): string {
  return `${BOARD_PREFIX}${board}`;
}

/** Padded to 4 digits, so a tournament's matches sort in order. */
export function matchKey(matchIndex: number): string {
  return `MATCH#${String(matchIndex).padStart(4, '0')}`;
}

/** The note that someone helps to run a tournament. */
export function administrationKey(subject: string, tournamentId: string) {
  return { tournamentId: administratorPartition(subject), itemKey: tournamentId };
}

export function administratorPartition(subject: string): string {
  return `ADMIN#${subject}`;
}

/** The note that someone registered for a tournament (spec: tournament-registration, D35). */
export function registrationKey(subject: string, tournamentId: string) {
  return { tournamentId: registrantPartition(subject), itemKey: tournamentId };
}

export function registrantPartition(subject: string): string {
  return `REGISTRANT#${subject}`;
}

const VisitItemSchema = z.object({ score: z.number().int(), dartsAtDouble: z.number().int() });

const BoardItemSchema = z.object({
  itemKey: z.string(),
  /** Of the paired device's token. In a BoardStatus it only says there is one. */
  tokenHash: z.string().optional(),
  pairedAt: z.string().optional(),
  lastSeenAt: z.string().optional(),
  live: z
    .object({
      matchIndex: z.number().int(),
      attempt: z.number().int(),
      legs: z.object({ top: z.number().int(), bottom: z.number().int() }),
      currentLeg: z
        .object({
          starter: z.enum(['top', 'bottom']),
          visits: z.object({ top: z.array(VisitItemSchema), bottom: z.array(VisitItemSchema) }),
          seq: z.number().int(),
        })
        .optional(),
    })
    .nullish(),
});

export function toBoardStatus(item: Record<string, unknown>): BoardStatus {
  const { itemKey, tokenHash, pairedAt = null, lastSeenAt = null, live = null } = BoardItemSchema.parse(item);
  return { board: Number(itemKey.slice(BOARD_PREFIX.length)), paired: tokenHash !== undefined, pairedAt, lastSeenAt, live };
}

/** What a device's token is checked against, and what its board is scoring. */
export function toPairedBoard(item: Record<string, unknown>): PairedBoard {
  const { tokenHash, lastSeenAt, live = null } = BoardItemSchema.parse(item);
  return { tokenHash, lastSeenAt, live };
}

const MatchItemSchema = z.object({
  matchIndex: z.number().int(),
  attempt: z.number().int(),
  board: z.number().int(),
  status: z.enum(['live', 'complete']),
  startedAt: z.string(),
  completedAt: z.string().optional(),
  match: MatchStateSchema,
}) satisfies z.ZodType<BoardMatch>;

export function toBoardMatch(item: Record<string, unknown>): BoardMatch {
  return MatchItemSchema.parse(item);
}
