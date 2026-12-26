import { type Place, groupBy, placeGroups } from './ranking';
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
  /** Every one entered, so a player can be here twice, as in `bestLegs`. */
  highestCheckouts: (PlayerEntry & { score: number })[];
  /** Fewest darts first. */
  bestLegs: (PlayerEntry & { darts: number })[];
}

/** `results` in the order they were played: a player's name is shown as it was first typed. */
export function divisionStats(results: readonly MatchResult[]): DivisionStats {
  return {
    most180s: rank(totals(results.flatMap((result) => result.oneEighties)), (a, b) => b.count - a.count),
    highestCheckouts: rank(results.flatMap((result) => result.checkouts), (a, b) => b.score - a.score),
    bestLegs: rank(results.flatMap((result) => result.bestLegs), (a, b) => a.darts - b.darts),
  };
}

/** The same name in the same team is the same player, ignoring case (D29). */
function totals(entries: MatchResult['oneEighties']): MatchResult['oneEighties'] {
  const players = new Map<string, MatchResult['oneEighties'][number]>();
  for (const { teamId, player, count } of entries) {
    const key = JSON.stringify([teamId, player.toLowerCase()]);
    const soFar = players.get(key) ?? { teamId, player, count: 0 };
    players.set(key, { ...soFar, count: soFar.count + count });
  }
  return [...players.values()];
}

function rank<T extends { player: string }>(entries: readonly T[], compare: (a: T, b: T) => number): (T & Place)[] {
  const groups = groupBy(entries, compare);
  return placeGroups(groups.map((group) => group.toSorted((a, b) => a.player.localeCompare(b.player, 'en'))));
}
