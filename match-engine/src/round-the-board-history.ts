import { z } from 'zod';
import { badRequest } from '@dartsy/shared/http';
import { DOUBLES } from './round-the-board';

/*
 * A player's finished Round the Board games (spec: round-the-board, History). match-completion-service writes one item
 * per game (match-completion-service/src/round-the-board.ts); this service only reads them, always in the caller's
 * own partition, newest first by the table's byCompletedAt index. The index projects every attribute and an item is
 * about 200 bytes, so the list has everything the screens show: there's no endpoint for a single game.
 *
 * Beside the games, match-completion keeps each player's personal best, the fewest darts they've finished in, as one
 * more item in their partition (D23). It has no completedAt, so the index never lists it.
 */

/**
 * The personal best item's sort key: `{ idpSubject, gameId: '#best', bestTotalDarts }`. match-completion-service writes
 * it (match-completion-service/src/round-the-board.ts, BEST_GAME_ID); the publisher's contract test checks they agree.
 */
export const BEST_GAME_ID = '#best';

/** A game in the list: GET /practice/roundTheBoard/history. */
export const RoundTheBoardHistoryEntrySchema = z.object({
  gameId: z.string(),
  completedAt: z.string(),
  totalDarts: z.number().int(),
  /** Darts thrown at each double, double 1 first. */
  dartsPerDouble: z.array(z.number().int()).length(DOUBLES),
});

export type RoundTheBoardHistoryEntry = z.infer<typeof RoundTheBoardHistoryEntrySchema>;

/** A stored item as a list entry: only the fields the list returns (not the key's idpSubject, nor the version). */
export function toRoundTheBoardEntry(item: Record<string, unknown>): RoundTheBoardHistoryEntry {
  return RoundTheBoardHistoryEntrySchema.parse({
    gameId: item.gameId,
    completedAt: item.completedAt,
    totalDarts: item.totalDarts,
    dartsPerDouble: item.dartsPerDouble,
  });
}

/** The personal best item's darts: null with no item (no games yet). Throws on an item that isn't one. */
export function toBest(item: Record<string, unknown> | undefined): number | null {
  return item === undefined ? null : z.number().int().parse(item.bestTotalDarts);
}

/** Where a page of the list ends: the index's sort key, and the table's, of its last game. */
export interface RoundTheBoardHistoryKey {
  completedAt: string;
  gameId: string;
}

/** The Round the Board history table, read only. */
export interface RoundTheBoardHistoryRepository {
  /** The user's games, newest first, starting after `after` if given: at most `limit`. */
  list(idpSubject: string, after: RoundTheBoardHistoryKey | undefined, limit: number): Promise<RoundTheBoardHistoryEntry[]>;
  /** The user's personal best: the fewest darts they've finished a game in. Null before their first game. */
  best(idpSubject: string): Promise<number | null>;
}

/** Games in a page of the list. */
export const PAGE_SIZE = 20;

export interface RoundTheBoardHistoryPage {
  games: RoundTheBoardHistoryEntry[];
  /** Pass as ?cursor= for the next page; null when this page is the last. */
  nextCursor: string | null;
  /** The fewest darts the caller has finished a game in, over every game, not just this page's. Null with no games. */
  bestTotalDarts: number | null;
}

const CursorSchema = z.object({ completedAt: z.string().min(1), gameId: z.string().min(1) });

/**
 * The cursor names a game only by its keys within the caller's partition: the partition key is never in it, so a
 * cursor can't reach another user's games, whatever it says.
 */
export function encodeCursor(key: RoundTheBoardHistoryKey): string {
  return Buffer.from(JSON.stringify({ completedAt: key.completedAt, gameId: key.gameId })).toString('base64url');
}

/** The key a cursor names. Throws 400 for anything this service didn't hand out. */
export function decodeCursor(cursor: string): RoundTheBoardHistoryKey {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    // Not JSON: left undefined, which the schema rejects below.
  }
  const result = CursorSchema.safeParse(value);
  if (!result.success) {
    throw badRequest(`Malformed cursor: ${cursor}`);
  }
  return result.data;
}

export class RoundTheBoardHistoryService {
  constructor(private readonly repository: RoundTheBoardHistoryRepository) {}

  /**
   * A page of the caller's games, newest first, with their personal best. Asks for one more than a page, so the last
   * page has no cursor (rather than one that leads to an empty page).
   */
  async list(idpSubject: string, cursor: string | undefined): Promise<RoundTheBoardHistoryPage> {
    const after = cursor === undefined ? undefined : decodeCursor(cursor);
    const [found, bestTotalDarts] = await Promise.all([
      this.repository.list(idpSubject, after, PAGE_SIZE + 1),
      this.repository.best(idpSubject),
    ]);
    const games = found.slice(0, PAGE_SIZE);
    return { games, nextCursor: found.length > PAGE_SIZE ? encodeCursor(games[PAGE_SIZE - 1]!) : null, bestTotalDarts };
  }
}
