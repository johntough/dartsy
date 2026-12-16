/*
 * Where each match card goes in the bracket (spec: tournaments, D19). Rounds are columns. A first-round match takes one
 * slot of height; a card in a later round sits centred between the two matches that feed it, so in round r it's
 * centred on 2^r slots. Pure, so the drawing is tested without a browser.
 */

/** A match card: two rows of a name and a score. */
export const CARD_HEIGHT = 88;
/** The height each first-round match takes, its card and the gap below it. */
export const SLOT_HEIGHT = 104;

/** The top of the card for the match at `position` (from the top) in `round` (0 for the first). */
export function cardTop(round: number, position: number): number {
  return (position + 0.5) * 2 ** round * SLOT_HEIGHT - CARD_HEIGHT / 2;
}

/** The height of the whole bracket, for `firstRoundMatches` matches in the first round. */
export function bracketHeight(firstRoundMatches: number): number {
  return firstRoundMatches * SLOT_HEIGHT;
}
