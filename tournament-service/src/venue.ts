import { z } from 'zod';

/*
 * Venues (spec: tournaments, D24). A venue is known by its key: its name normalised, so that "The Rose & Crown" and
 * "the rose and crown " are the same venue. The key is the venues table's sort key, which makes de-duplication a
 * conditional write rather than a search, and it's safe in a URL path. The UI normalises what's typed the same way to
 * match venues in the browser (D24, D27).
 */

export const VENUE_NAME_MAX_LENGTH = 40;

/** Every venue item's partition key: venues are few and small, so they're listed with one Query. */
export const VENUE_SCOPE = 'VENUE';

/** A name normalised for matching: NFKC, lower case, & as "and", punctuation dropped, words joined by "-". */
export function normaliseKey(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll('&', ' and ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .trim()
    .split(/\s+/)
    .join('-');
}

/** Letters, digits, spaces and punctuation: no control or invisible formatting characters. */
export const PRINTABLE = /^[^\p{C}]+$/u;

/** A venue's name as typed: trimmed, 1-40 printable characters, with at least one letter or digit to key it by. */
export const VenueNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(VENUE_NAME_MAX_LENGTH)
  .regex(PRINTABLE)
  .refine((name) => normaliseKey(name) !== '', { message: 'A venue needs a letter or a digit' });

/** A venue as GET /venues returns it. */
export interface Venue {
  venueKey: string;
  /** The name as it was first typed. Never changes, so the copies in tournaments stay right. */
  displayName: string;
  tournamentCount: number;
  lastTournamentAt: string;
}

/** A stored venue item as the API returns it: only these fields, and a stored item that isn't one throws. */
export function toVenue(item: Record<string, unknown>): Venue {
  return VenueSchema.parse({
    venueKey: item.venueKey,
    displayName: item.displayName,
    tournamentCount: item.tournamentCount,
    lastTournamentAt: item.lastTournamentAt,
  });
}

const VenueSchema = z.object({
  venueKey: z.string(),
  displayName: z.string(),
  tournamentCount: z.number().int(),
  lastTournamentAt: z.string(),
});
