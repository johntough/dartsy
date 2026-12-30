/*
 * The draw for a knockout tournament (spec: tournaments, D5). No imports, so it stays a pure function of its inputs.
 *
 * For N players the bracket has P lines, the smallest power of two at least N, and P - N of them are byes. The byes
 * go where the standard seeding template puts its numbers above N: in round 1 line s always meets line P + 1 - s, so
 * each bye meets one of the numbers 1 to P - N, never another bye, and every half, quarter and eighth of the bracket
 * gets as near an equal share of the byes as it can (its two halves' shares differ by at most one). Where the byes go
 * depends only on N; the players are shuffled into the other lines, so none is favoured.
 */

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 512;

/** A random integer from 0 up to, but not including, `maxExclusive`. crypto.randomInt in the service; seeded in tests. */
export type Rng = (maxExclusive: number) => number;

/** The number of lines in a bracket for `players`: the smallest power of two at least that, and at least 2. */
export function bracketSize(players: number): number {
  let size = 2;
  while (size < players) size *= 2;
  return size;
}

/**
 * The standard seeding template for a bracket of `size` lines (a power of two): the seed number on each line, top to
 * bottom. [1, 2], then each doubling replaces each s with s and (new length + 1 - s): 1 8 4 5 2 7 3 6 for 8 lines.
 */
export function seedTemplate(size: number): number[] {
  let template = [1, 2];
  while (template.length < size) {
    const length = template.length * 2;
    template = template.flatMap((seed) => [seed, length + 1 - seed]);
  }
  return template;
}

/** The names in a random order: a Fisher-Yates shuffle with `rng`. */
export function shuffle(names: readonly string[], rng: Rng): string[] {
  const shuffled = [...names];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  return shuffled;
}

/** The draw: every line of the bracket, top to bottom, with a player's name or null for a bye. The names are shuffled. */
export function makeDraw(names: readonly string[], rng: Rng): (string | null)[] {
  const shuffled = shuffle(names, rng);
  let next = 0;
  return seedTemplate(bracketSize(names.length)).map((seed) => (seed > names.length ? null : shuffled[next++]!));
}
