import { z } from 'zod';
import { MAX_ATTEMPTS } from './finish-121';
import { PAGE_SIZE, type RoundTheBoardHistoryKey, decodeCursor, encodeCursor } from './round-the-board-history';

/*
 * A player's finished 121 Finish games (spec: 121-finish, D13), kept, paged and read as Round the Board's are
 * (round-the-board-history.ts): one item per game, written by match-completion-service, and one more for the personal
 * best, under the same key. Here that's the highest checkout, and the fewest attempts it took.
 */

/** A game in the list: GET /practice/finish121/history. */
export const Finish121HistoryEntrySchema = z.object({
  gameId: z.string(),
  completedAt: z.string(),
  /** Null, as attemptsToHighest is, if nothing was checked out. */
  highestCheckout: z.number().int().nullable(),
  /** Every attempt up to and including the first that checked it out. */
  attemptsToHighest: z.number().int().nullable(),
  /** Each attempt, in order: 0 for a miss, or the darts it was checked out within. */
  attempts: z.array(z.number().int()).min(1).max(MAX_ATTEMPTS),
});

export type Finish121HistoryEntry = z.infer<typeof Finish121HistoryEntrySchema>;

/** A stored item as a list entry: the schema drops what the list doesn't return (the key's idpSubject, the version). */
export function toFinish121Entry(item: Record<string, unknown>): Finish121HistoryEntry {
  return Finish121HistoryEntrySchema.parse(item);
}

/** A personal best: the highest checkout, and the fewest attempts it took. */
export interface BestCheckout {
  checkout: number;
  attempts: number;
}

/** The personal best item's checkout: null with no item (nothing checked out yet). Throws on an item that isn't one. */
export function toBestCheckout(item: Record<string, unknown> | undefined): BestCheckout | null {
  if (item === undefined) return null;
  const { bestCheckout, bestAttempts } = z
    .object({ bestCheckout: z.number().int(), bestAttempts: z.number().int() })
    .parse(item);
  return { checkout: bestCheckout, attempts: bestAttempts };
}

/** The 121 Finish history table, read only. */
export interface Finish121HistoryRepository {
  /** The user's games, newest first, starting after `after` if given: at most `limit`. */
  list(idpSubject: string, after: RoundTheBoardHistoryKey | undefined, limit: number): Promise<Finish121HistoryEntry[]>;
  /** The user's personal best. Null until they finish a game with a checkout. */
  best(idpSubject: string): Promise<BestCheckout | null>;
}

export interface Finish121HistoryPage {
  games: Finish121HistoryEntry[];
  /** Pass as ?cursor= for the next page; null when this page is the last. */
  nextCursor: string | null;
  /** The caller's best over every game, not just this page's. Null until they finish one with a checkout. */
  best: BestCheckout | null;
}

export class Finish121HistoryService {
  constructor(private readonly repository: Finish121HistoryRepository) {}

  /** A page of the caller's games, newest first, with their personal best. One more than a page, as Round the Board's. */
  async list(idpSubject: string, cursor: string | undefined): Promise<Finish121HistoryPage> {
    const after = cursor === undefined ? undefined : decodeCursor(cursor);
    const [found, best] = await Promise.all([
      this.repository.list(idpSubject, after, PAGE_SIZE + 1),
      this.repository.best(idpSubject),
    ]);
    const games = found.slice(0, PAGE_SIZE);
    return { games, nextCursor: found.length > PAGE_SIZE ? encodeCursor(games[PAGE_SIZE - 1]!) : null, best };
  }
}
