/*
 * Where each match card goes in the bracket (spec: tournaments, D19). Rounds are columns. A first-round match takes one
 * slot of height; a card in a later round sits centred between the two matches that feed it, so in round r it's
 * centred on 2^r slots. Pure, so the drawing is tested without a browser.
 */

/** A match card: two rows of a name and a score. */
export const CARD_HEIGHT = 88;
/** The height each first-round match takes, its card and the gap below it. */
export const SLOT_HEIGHT = 104;
/** What a slot has besides, for who marks a match below its card: two lines, as some don't fit in one on a small phone. */
export const MARKER_HEIGHT = 28;

/** The top of the card for the match at `position` (from the top) in `round` (0 for the first). `below`: MARKER_HEIGHT, or 0. */
export function cardTop(round: number, position: number, below: number): number {
  return (position + 0.5) * 2 ** round * (SLOT_HEIGHT + below) - (CARD_HEIGHT + below) / 2;
}

/** The height of the whole bracket, for `firstRoundMatches` matches in the first round. */
export function bracketHeight(firstRoundMatches: number, below: number): number {
  return firstRoundMatches * (SLOT_HEIGHT + below);
}
