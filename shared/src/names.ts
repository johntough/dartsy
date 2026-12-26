/*
 * Names people type: venues', leagues' and players'. The UI normalises them the same way (ui/src/lib/venues.ts), to match
 * what's typed in the browser.
 */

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
