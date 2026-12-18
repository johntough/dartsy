import { z } from 'zod';
import { logger } from './config';
import { badRequest, notFound } from '@dartsy/shared/http';
import { LegSchema, javaBoolean, javaInt, javaString } from '@dartsy/shared/match-state';

/*
 * A player's completed matches (spec: game-history). match-completion-service writes one item per match to the match
 * history table; this service only reads them, always in the caller's own partition.
 *
 * The item: idpSubject and matchId (the key), completedAt (the index's sort key), summary (everything the list shows,
 * the only attribute the index projects), legs and version. Read as leniently as the match itself: a field a later
 * version adds, and an older item lacks, reads as 0, false or null rather than failing the whole page.
 */

/** One player's totals for the match, as match-completion took them from the completed match. */
const HistoryPlayerSchema = z.object({
  name: javaString,
  location: javaString,
  legsWon: javaInt,
  highestCheckout: javaInt,
  bestLeg: javaInt,
  oneHundredAndEightyCount: javaInt,
  oneHundredAndFortyCount: javaInt,
  oneHundredCount: javaInt,
  totalMatchScore: javaInt,
  totalMatchDartsThrown: javaInt,
  firstNineScore: javaInt,
  firstNineDartsThrown: javaInt,
});

/** What the list shows of a match. `player` is the caller, who started the match; `opponent` the other player. */
const MatchSummarySchema = z.object({
  initialStartingScore: javaInt,
  totalLegs: javaInt,
  won: javaBoolean,
  opponentIsBot: javaBoolean,
  player: HistoryPlayerSchema,
  opponent: HistoryPlayerSchema,
});

/** A match in the list: GET /user/me/matches. */
export const MatchHistoryEntrySchema = z.object({
  matchId: z.string(),
  completedAt: z.string(),
  ...MatchSummarySchema.shape,
});

/** A match with its legs: GET /user/me/matches/{matchId}. Legs are oldest first; none for a match from before them. */
export const MatchHistoryDetailSchema = MatchHistoryEntrySchema.extend({
  legs: z.preprocess((value) => value ?? [], z.array(LegSchema)),
});

export type MatchHistoryEntry = z.infer<typeof MatchHistoryEntrySchema>;
export type MatchHistoryDetail = z.infer<typeof MatchHistoryDetailSchema>;

/** A stored item, from the index (no legs) or the table, as a list entry. */
export function toEntry(item: Record<string, unknown>): MatchHistoryEntry {
  return MatchHistoryEntrySchema.parse({ matchId: item.matchId, completedAt: item.completedAt, ...summaryOf(item) });
}

/** A stored item from the table, with its legs. */
export function toDetail(item: Record<string, unknown>): MatchHistoryDetail {
  return MatchHistoryDetailSchema.parse({
    matchId: item.matchId,
    completedAt: item.completedAt,
    ...summaryOf(item),
    legs: item.legs,
  });
}

function summaryOf(item: Record<string, unknown>): Record<string, unknown> {
  // An item with no summary at all fails on its players, which are required.
  return (item.summary ?? {}) as Record<string, unknown>;
}

/** Where a page of the list ends: the index's sort key, and the table's, of its last match. */
export interface HistoryKey {
  completedAt: string;
  matchId: string;
}

/** The match history table, read only. */
export interface MatchHistoryRepository {
  /** The user's matches, newest first, starting after `after` if given: at most `limit`. */
  list(idpSubject: string, after: HistoryKey | undefined, limit: number): Promise<MatchHistoryEntry[]>;
  /** One of the user's matches, with its legs. Undefined if they have none with this ID. */
  find(idpSubject: string, matchId: string): Promise<MatchHistoryDetail | undefined>;
}

/** Matches in a page of the list. */
export const PAGE_SIZE = 20;

export interface MatchHistoryPage {
  matches: MatchHistoryEntry[];
  /** Pass as ?cursor= for the next page; null when this page is the last. */
  nextCursor: string | null;
}

const CursorSchema = z.object({ completedAt: z.string().min(1), matchId: z.string().min(1) });

/**
 * The cursor names a match only by its keys within the caller's partition: the partition key is never in it, so a
 * cursor can't reach another user's matches, whatever it says.
 */
export function encodeCursor(key: HistoryKey): string {
  return Buffer.from(JSON.stringify({ completedAt: key.completedAt, matchId: key.matchId })).toString('base64url');
}

/** The key a cursor names. Throws 400 for anything this service didn't hand out. */
export function decodeCursor(cursor: string): HistoryKey {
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

export class MatchHistoryService {
  constructor(private readonly repository: MatchHistoryRepository) {}

  /**
   * A page of the caller's matches, newest first. Asks for one more than a page, so the last page has no cursor (rather
   * than one that leads to an empty page).
   */
  async list(idpSubject: string, cursor: string | undefined): Promise<MatchHistoryPage> {
    const after = cursor === undefined ? undefined : decodeCursor(cursor);
    const found = await this.repository.list(idpSubject, after, PAGE_SIZE + 1);
    const matches = found.slice(0, PAGE_SIZE);
    return { matches, nextCursor: found.length > PAGE_SIZE ? encodeCursor(matches[PAGE_SIZE - 1]!) : null };
  }

  /** One of the caller's matches, with its legs. 404 if they have none with this ID. */
  async find(idpSubject: string, matchId: string): Promise<MatchHistoryDetail> {
    const match = await this.repository.find(idpSubject, matchId);
    if (match === undefined) {
      logger.warn(`Match ${matchId} not in the history of user ${idpSubject}`, { matchId });
      throw notFound(`Match ${matchId} not found`);
    }
    return match;
  }
}
