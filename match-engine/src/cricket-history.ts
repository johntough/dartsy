import { z } from 'zod';
import { MAX_BOT_LEVEL, MAX_VISITS } from './cricket';
import { PAGE_SIZE, type RoundTheBoardHistoryKey, decodeCursor, encodeCursor } from './round-the-board-history';

/*
 * A player's finished Cricket games (spec: cricket, D22), kept, paged and read as Round the Board's are
 * (round-the-board-history.ts): one item per game, written by match-completion-service, and one more for the personal
 * best, under the same key. Here that's the highest marks per round, won or lost, in hundredths (D21).
 */

/** A game in the list: GET /practice/cricket/history. */
export const CricketHistoryEntrySchema = z.object({
  gameId: z.string(),
  completedAt: z.string(),
  botLevel: z.number().int().min(1).max(MAX_BOT_LEVEL),
  firstThrower: z.enum(['player', 'bot']),
  won: z.boolean(),
  /** The player's darts, the marks of theirs that counted, and their points. */
  darts: z.number().int(),
  marks: z.number().int(),
  points: z.number().int(),
  botPoints: z.number().int(),
  /** Each visit, in order, the player's and the bot's taking turns. */
  visits: z.array(z.array(z.string())).min(1).max(MAX_VISITS),
});

export type CricketHistoryEntry = z.infer<typeof CricketHistoryEntrySchema>;

/** A stored item as a list entry: the schema drops what the list doesn't return (the key's idpSubject, the version). */
export function toCricketEntry(item: Record<string, unknown>): CricketHistoryEntry {
  return CricketHistoryEntrySchema.parse(item);
}

/** The personal best item's MPR, in hundredths: null with no item. Throws on an item that isn't one. */
export function toBestMpr(item: Record<string, unknown> | undefined): number | null {
  return item === undefined ? null : z.number().int().parse(item.bestMprHundredths);
}

/** The Cricket history table, read only. */
export interface CricketHistoryRepository {
  /** The user's games, newest first, starting after `after` if given: at most `limit`. */
  list(idpSubject: string, after: RoundTheBoardHistoryKey | undefined, limit: number): Promise<CricketHistoryEntry[]>;
  /** The user's best MPR, in hundredths. Null until they finish a game. */
  best(idpSubject: string): Promise<number | null>;
}

export interface CricketHistoryPage {
  games: CricketHistoryEntry[];
  /** Pass as ?cursor= for the next page; null when this page is the last. */
  nextCursor: string | null;
  /** The caller's best MPR over every game, in hundredths, not just this page's. Null until they finish one. */
  best: number | null;
}

export class CricketHistoryService {
  constructor(private readonly repository: CricketHistoryRepository) {}

  /** A page of the caller's games, newest first, with their personal best. One more than a page, as Round the Board's. */
  async list(idpSubject: string, cursor: string | undefined): Promise<CricketHistoryPage> {
    const after = cursor === undefined ? undefined : decodeCursor(cursor);
    const [found, best] = await Promise.all([
      this.repository.list(idpSubject, after, PAGE_SIZE + 1),
      this.repository.best(idpSubject),
    ]);
    const games = found.slice(0, PAGE_SIZE);
    return { games, nextCursor: found.length > PAGE_SIZE ? encodeCursor(games[PAGE_SIZE - 1]!) : null, best };
  }
}
