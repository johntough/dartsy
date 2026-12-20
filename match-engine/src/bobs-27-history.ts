import { z } from 'zod';
import { ROUNDS } from './bobs-27';
import { PAGE_SIZE, type RoundTheBoardHistoryKey, decodeCursor, encodeCursor } from './round-the-board-history';

/*
 * A player's finished Bob's 27 games (spec: bobs-27, D14), kept, paged and read as Round the Board's are
 * (round-the-board-history.ts): one item per game, written by match-completion-service, and one more for the personal
 * best, under the same key. Here that's the highest score.
 */

/** A game in the list: GET /practice/bobs27/history. The UI works out its grade from the score (D12). */
export const Bobs27HistoryEntrySchema = z.object({
  gameId: z.string(),
  completedAt: z.string(),
  score: z.number().int(),
  /** Darts that hit in each round played, double 1 first: fewer than 21 rounds if the game ended in a bust. */
  hitsPerDouble: z.array(z.number().int()).min(1).max(ROUNDS),
});

export type Bobs27HistoryEntry = z.infer<typeof Bobs27HistoryEntrySchema>;

/** A stored item as a list entry: the schema drops what the list doesn't return (the key's idpSubject, the version). */
export function toBobs27Entry(item: Record<string, unknown>): Bobs27HistoryEntry {
  return Bobs27HistoryEntrySchema.parse(item);
}

/** The personal best item's score: null with no item (no game finished above 0 yet). Throws on an item that isn't one. */
export function toBestScore(item: Record<string, unknown> | undefined): number | null {
  return item === undefined ? null : z.number().int().parse(item.bestScore);
}

/** The Bob's 27 history table, read only. */
export interface Bobs27HistoryRepository {
  /** The user's games, newest first, starting after `after` if given: at most `limit`. */
  list(idpSubject: string, after: RoundTheBoardHistoryKey | undefined, limit: number): Promise<Bobs27HistoryEntry[]>;
  /** The user's personal best: their highest score. Null until they finish a game above 0. */
  best(idpSubject: string): Promise<number | null>;
}

export interface Bobs27HistoryPage {
  games: Bobs27HistoryEntry[];
  /** Pass as ?cursor= for the next page; null when this page is the last. */
  nextCursor: string | null;
  /** The caller's highest score over every game, not just this page's. Null until they finish one above 0. */
  bestScore: number | null;
}

export class Bobs27HistoryService {
  constructor(private readonly repository: Bobs27HistoryRepository) {}

  /** A page of the caller's games, newest first, with their personal best. One more than a page, as Round the Board's. */
  async list(idpSubject: string, cursor: string | undefined): Promise<Bobs27HistoryPage> {
    const after = cursor === undefined ? undefined : decodeCursor(cursor);
    const [found, bestScore] = await Promise.all([
      this.repository.list(idpSubject, after, PAGE_SIZE + 1),
      this.repository.best(idpSubject),
    ]);
    const games = found.slice(0, PAGE_SIZE);
    return { games, nextCursor: found.length > PAGE_SIZE ? encodeCursor(games[PAGE_SIZE - 1]!) : null, bestScore };
  }
}
