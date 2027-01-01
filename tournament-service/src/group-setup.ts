/*
 * What fits in a tournament's groups (spec: group-tournaments, "What fits", D3, D4): a group has 3 to 8 players, their
 * sizes differ by at most one, and at least one player in each goes out. No imports: a pure function of the numbers.
 */

export const GROUP_COUNTS = [2, 4, 8] as const;
export const ADVANCING = [1, 2, 4] as const;
export const MIN_GROUP_PLAYERS = 8;
export const MAX_GROUP_PLAYERS = 48;
const MIN_GROUP_SIZE = 3;
const MAX_GROUP_SIZE = 8;
/** Players in the knockout: it has no byes, and starts at the semi-finals, the quarter-finals or the last 16. */
const KNOCKOUT_SIZES = [4, 8, 16];

export type GroupCount = (typeof GROUP_COUNTS)[number];
export type Advancing = (typeof ADVANCING)[number];

/** What the director chooses: fixed once the draw is made. */
export interface GroupSettings {
  /** The most names that can be entered (D3). The groups follow from those that are. */
  maxPlayers: number;
  groupCount: GroupCount;
  /** How many go through from each group. */
  advancing: Advancing;
  /** Every group match's. The knockout's is the tournament's format. */
  bestOf: number;
}

/** A tournament's groups, as stored: without this, it's a knockout alone. */
export interface GroupStage extends GroupSettings {
  /**
   * Names by group and seat; none until the draw. Seats are numbered across all the groups, so a player keeps theirs
   * whatever they're called.
   */
  groups: string[][];
  /** Seats of the players removed since the draw (D15): none of their matches count. */
  removed: number[];
  /** Nearest the bull: seats that were level, best first (D35). Only for those still level (D37). */
  bulls: number[][];
  /** Who marks each match, by its number: once it's on a board, or the director has chosen (D38-D45). */
  markers: Record<string, Marker>;
  /** The matches with a result, in the order they finished. */
  finished: number[];
  /** The group matches a board scored, by number: for the averages (D13). */
  totals: Record<string, MatchTotals>;
}

/** A seat, or someone the director has found. */
export type Marker = number | 'volunteer';

/** Each player's score and darts thrown in a match. */
export interface MatchTotals {
  top: [score: number, darts: number];
  bottom: [score: number, darts: number];
}

/** A stage before its draw. */
export function undrawnStage(settings: GroupSettings): GroupStage {
  return { ...settings, groups: [], removed: [], bulls: [], markers: {}, finished: [], totals: {} };
}

/** How many groups `players` can be split into: none unless there are 8 to 48. */
export function groupCountsFor(players: number): GroupCount[] {
  if (players < MIN_GROUP_PLAYERS || players > MAX_GROUP_PLAYERS) return [];
  return GROUP_COUNTS.filter(
    (count) => Math.floor(players / count) >= MIN_GROUP_SIZE && Math.ceil(players / count) <= MAX_GROUP_SIZE,
  );
}

/** How many can go through from each of `groupCount` groups. */
export function advancingFor(players: number, groupCount: GroupCount): Advancing[] {
  const smallest = Math.floor(players / groupCount);
  return ADVANCING.filter((advancing) => KNOCKOUT_SIZES.includes(groupCount * advancing) && advancing < smallest);
}

/** Whether this many players can be entered with these settings, and drawn. */
export function fits(players: number, { maxPlayers, groupCount, advancing }: GroupSettings): boolean {
  return (
    players <= maxPlayers &&
    groupCountsFor(players).includes(groupCount) &&
    advancingFor(players, groupCount).includes(advancing)
  );
}

/**
 * The groups there'd be for this many players: as the director chose, if that's possible, or the default for that many (D5;
 * spec: tournament-registration, D15). Too few for any groups yet: for the most there can be.
 */
export function planFor(players: number, settings: GroupSettings): Pick<GroupSettings, 'groupCount' | 'advancing'> {
  const expected = players < MIN_GROUP_PLAYERS ? settings.maxPlayers : players;
  if (fits(expected, settings)) return { groupCount: settings.groupCount, advancing: settings.advancing };
  return { groupCount: expected <= 12 ? 2 : expected <= 24 ? 4 : 8, advancing: 2 };
}

/** Players in the knockout, once the groups finish. */
export function knockoutSize({ groupCount, advancing }: Pick<GroupSettings, 'groupCount' | 'advancing'>): number {
  return groupCount * advancing;
}
