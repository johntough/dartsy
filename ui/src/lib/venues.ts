import type { Venue } from "@/lib/tournament";
import { PRINTABLE } from "@/lib/tournament-names";

/*
 * Choosing a venue as it's typed, and finding one in the list's search (spec: tournaments, D24, D27). The venues are
 * few, so the UI has them all and matches them here, letter by letter, rather than asking match-engine each time.
 */

export const VENUE_NAME_MAX_LENGTH = 40;

/** The most venues suggested at once. */
export const MAX_SUGGESTIONS = 8;

/**
 * A name normalised for matching, exactly as tournament-service does it (tournament-service/src/venue.ts, checked by
 * the contract test): NFKC, lower case, & as "and", punctuation dropped, words joined by "-". The Rose & Crown is the-rose-and-crown.
 */
export function normaliseKey(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("&", " and ")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .trim()
    .split(/\s+/)
    .join("-");
}

/**
 * The venues whose names contain what's typed, normalised the same way, so "crown" finds "The Rose & Crown". Names
 * that start with it come first, then the rest, each alphabetically. At most `limit`; none for nothing typed.
 */
export function matchVenues(venues: readonly Venue[], typed: string, limit = MAX_SUGGESTIONS): Venue[] {
  const key = normaliseKey(typed);
  if (key === "") return [];
  const matching = venues.filter((venue) => venue.venueKey.includes(key));
  const byName = (a: Venue, b: Venue) => a.displayName.localeCompare(b.displayName);
  return [
    ...matching.filter((venue) => venue.venueKey.startsWith(key)).sort(byName),
    ...matching.filter((venue) => !venue.venueKey.startsWith(key)).sort(byName),
  ].slice(0, limit);
}

/** The saved venue that what's typed already is, ignoring case and punctuation: "the crown" is "The Crown". */
export function exactVenue(venues: readonly Venue[], typed: string): Venue | undefined {
  const key = normaliseKey(typed);
  return venues.find((venue) => venue.venueKey === key);
}

/** Whether a match can be played there (spec: leagues, D51): null is the home team's, and a neutral venue needs a name. */
export function isVenue(venue: string | null): boolean {
  if (venue === null) return true;
  const name = venue.trim();
  return name.length <= VENUE_NAME_MAX_LENGTH && PRINTABLE.test(name) && normaliseKey(name) !== "";
}

/** Venues' names to choose from, A to Z: each venue once, by the first of its spellings. Those with no name yet are left out. */
export function mergeVenues(names: readonly string[]): string[] {
  const byKey = new Map(names.toReversed().map((name) => [normaliseKey(name), name]));
  byKey.delete("");
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

/** What's typed, or, if it's one of these venues spelt another way, that venue's name. */
export function savedSpelling(names: readonly string[], typed: string): string {
  return names.find((name) => normaliseKey(name) === normaliseKey(typed)) ?? typed;
}

/** Whether what's typed can be added as a new venue: a name match-engine will accept, and not one already saved. */
export function canAddVenue(venues: readonly Venue[], typed: string): boolean {
  const name = typed.trim();
  return (
    name.length <= VENUE_NAME_MAX_LENGTH &&
    /^[^\p{C}]+$/u.test(name) &&
    normaliseKey(name) !== "" &&
    exactVenue(venues, name) === undefined
  );
}
