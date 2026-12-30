import { type Rng, shuffle } from './tournament-draw';

/*
 * The draw for the groups, and the order each plays in (spec: group-tournaments, D7, D8, D38). Pure.
 */

/** Deals the players, shuffled, into groups in turn, so that any groups with one more are the first ones. */
export function dealGroups(names: readonly string[], groupCount: number, rng: Rng): string[][] {
  const shuffled = shuffle(names, rng);
  return Array.from({ length: groupCount }, (_, group) => shuffled.filter((_name, i) => i % groupCount === group));
}

/** One match: the places in the group of its top and bottom players, and of whoever marks it. */
export type Fixture = readonly [top: number, bottom: number, marker: number];

/**
 * Every match of a group, by its size, in the order they're played. Found by a search (the spec has its results): in
 * groups of 5 to 8 nobody plays twice in a row, nor marks the match before one they play, and in 3 and 4 it happens as
 * little as it can. Matches are numbered by this order, so changing it would change tournaments already drawn.
 */
export const ORDER_OF_PLAY: Readonly<Record<number, readonly Fixture[]>> = {
  3: [[0, 2, 1], [0, 1, 2], [1, 2, 0]],
  4: [[1, 2, 0], [0, 3, 2], [0, 1, 3], [2, 3, 1], [0, 2, 3], [1, 3, 2]],
  5: [
    [0, 1, 2], [3, 4, 1], [0, 2, 4], [1, 3, 0], [2, 4, 1],
    [0, 3, 2], [1, 4, 0], [2, 3, 1], [0, 4, 3], [1, 2, 4],
  ],
  6: [
    [1, 2, 5], [0, 4, 1], [3, 5, 2], [1, 4, 5], [0, 3, 4],
    [2, 5, 0], [3, 4, 1], [0, 5, 4], [1, 3, 4], [0, 2, 3],
    [4, 5, 2], [0, 1, 5], [2, 3, 0], [1, 5, 3], [2, 4, 3],
  ],
  7: [
    [0, 2, 4], [1, 5, 2], [4, 6, 5], [2, 3, 1], [0, 6, 4], [3, 5, 6], [1, 4, 0],
    [3, 6, 5], [2, 4, 3], [0, 1, 3], [4, 5, 2], [1, 6, 4], [0, 5, 6], [1, 3, 0],
    [2, 5, 1], [3, 4, 5], [2, 6, 1], [0, 3, 6], [1, 2, 3], [0, 4, 2], [5, 6, 0],
  ],
  8: [
    [1, 4, 0], [2, 5, 4], [3, 7, 2], [0, 6, 3], [4, 7, 5], [3, 6, 7], [0, 1, 6],
    [2, 7, 1], [3, 5, 2], [0, 4, 3], [5, 6, 0], [1, 2, 7], [3, 4, 1], [0, 2, 4],
    [6, 7, 0], [1, 5, 6], [0, 3, 5], [2, 4, 3], [5, 7, 4], [1, 6, 5], [2, 3, 6],
    [1, 7, 2], [4, 6, 1], [0, 5, 7], [2, 6, 7], [4, 5, 1], [0, 7, 6], [1, 3, 4],
  ],
};
