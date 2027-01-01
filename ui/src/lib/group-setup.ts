/*
 * What fits in a tournament's groups (spec: group-tournaments, "What fits", D3-D5), so that only what tournament-service
 * accepts is ever offered: a group has 3 to 8 players, their sizes differ by at most one, and at least one player in each
 * goes out. group-setup.test.ts checks these against tournament-service's own rules, for every number of players.
 */

export const MIN_GROUP_PLAYERS = 8;
export const MAX_GROUP_PLAYERS = 48;
export const DEFAULT_MAX_PLAYERS = 24;
export const DEFAULT_GROUP_BEST_OF = 3;

const GROUP_COUNTS = [2, 4, 8];
const ADVANCING = [1, 2, 4];
const DEFAULT_ADVANCING = 2;
/** The most in a group unless its organiser asks for more: a board gets through 15 matches in a night. */
const COMFORTABLE_GROUP_SIZE = 6;
/** What the knockout starts with, by how many players are in it. */
const FIRST_ROUNDS: Record<number, string> = { 4: "semi-finals", 8: "quarter-finals", 16: "last 16" };

/** How players are split, and how many go through from each group. */
export interface GroupSplit {
  groupCount: number;
  advancing: number;
}

const smallest = (players: number, groupCount: number) => Math.floor(players / groupCount);
const largest = (players: number, groupCount: number) => Math.ceil(players / groupCount);

/** How many groups `players` can be split into: none unless there are 8 to 48. */
export function groupCountsFor(players: number): number[] {
  if (players < MIN_GROUP_PLAYERS || players > MAX_GROUP_PLAYERS) return [];
  return GROUP_COUNTS.filter((count) => smallest(players, count) >= 3 && largest(players, count) <= 8);
}

/** How many can go through from each of `groupCount` groups. */
export function advancingFor(players: number, groupCount: number): number[] {
  return ADVANCING.filter((advancing) => groupCount * advancing in FIRST_ROUNDS && advancing < smallest(players, groupCount));
}

/**
 * How to split `players`, keeping what was chosen if it fits, and otherwise the default for that many (D5): the fewest
 * groups of up to 6, with 2 going through. Null if they can't be split.
 */
export function splitFor(players: number, chosen: GroupSplit | null): GroupSplit | null {
  const counts = groupCountsFor(players);
  if (counts.length === 0) return null;
  const groupCount =
    counts.find((count) => count === chosen?.groupCount) ?? counts.find((count) => largest(players, count) <= COMFORTABLE_GROUP_SIZE)!;
  const advancing = advancingFor(players, groupCount).find((count) => count === chosen?.advancing) ?? DEFAULT_ADVANCING;
  return { groupCount, advancing };
}

/**
 * How many to work the groups out from: those confirmed, or as many as there can be while there are too few for any groups
 * (spec: tournament-registration, D15).
 */
export function playersToSplit(confirmed: number, maxPlayers: number): number {
  return confirmed < MIN_GROUP_PLAYERS ? maxPlayers : confirmed;
}

const matchesIn = (size: number) => (size * (size - 1)) / 2;

/** The split in words (D4): "19 players: 3 groups of 5 and 1 of 4. 4 boards, up to 10 matches on each. Top 2 go through…" */
export function splitText(players: number, { groupCount, advancing }: GroupSplit): string {
  const size = largest(players, groupCount);
  const smaller = groupCount * size - players;
  const bigger = groupCount - smaller;
  const groups = `${bigger} ${bigger === 1 ? "group" : "groups"} of ${size}${smaller > 0 ? ` and ${smaller} of ${size - 1}` : ""}`;
  const matches = `${groupCount} boards, ${smaller > 0 ? "up to " : ""}${matchesIn(size)} matches on each`;
  const through = advancing === 1 ? "The winner of each group goes" : `The top ${advancing} in each group go`;
  return `${players} players: ${groups}. ${matches}. ${through} through to the ${FIRST_ROUNDS[groupCount * advancing]}.`;
}
