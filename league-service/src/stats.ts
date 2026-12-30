import { type Place, groupBy, placeGroups } from '@dartsy/shared/ranking';
import type { MatchResult } from './result-rules';

/*
 * A division's stats, worked out from its results as its table is (spec: leagues, D29, D30).
 */

interface PlayerEntry extends Place {
  teamId: string;
  player: string;
}

/** Each best first, and A to Z within a shared position. All of them: how many to show is the page's choice. */
export interface DivisionStats {
  /** Each player's total. */
  most180s: (PlayerEntry & { count: number })[];
  /** Each player's highest. */
  highestCheckouts: (PlayerEntry & { score: number })[];
  /** Each player's fewest darts, fewest first. */
  bestLegs: (PlayerEntry & { darts: number })[];
}

/** `results` in the order they were played: a player's name is shown as it was first typed. */
export function divisionStats(results: readonly MatchResult[]): DivisionStats {
  return {
    most180s: rank(
      onePerPlayer(results.flatMap((result) => result.oneEighties), (a, b) => ({ ...a, count: a.count + b.count })),
      (a, b) => b.count - a.count,
    ),
    highestCheckouts: rank(
      onePerPlayer(results.flatMap((result) => result.checkouts), (a, b) => ({ ...a, score: Math.max(a.score, b.score) })),
      (a, b) => b.score - a.score,
    ),
    bestLegs: rank(
      onePerPlayer(results.flatMap((result) => result.bestLegs), (a, b) => ({ ...a, darts: Math.min(a.darts, b.darts) })),
      (a, b) => a.darts - b.darts,
    ),
  };
}

/** Combines each player's entries. The same name in the same team is the same player, ignoring case (D29). */
function onePerPlayer<T extends { teamId: string; player: string }>(entries: readonly T[], combine: (soFar: T, next: T) => T): T[] {
  const players = new Map<string, T>();
  for (const entry of entries) {
    const key = JSON.stringify([entry.teamId, entry.player.toLowerCase()]);
    const soFar = players.get(key);
    players.set(key, soFar === undefined ? entry : combine(soFar, entry));
  }
  return [...players.values()];
}

function rank<T extends { player: string }>(entries: readonly T[], compare: (a: T, b: T) => number): (T & Place)[] {
  const groups = groupBy(entries, compare);
  return placeGroups(groups.map((group) => group.toSorted((a, b) => a.player.localeCompare(b.player, 'en'))));
}
