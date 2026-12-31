import { groupBy, placeGroups } from '@dartsy/shared/ranking';
import { standings } from '@dartsy/shared/standings';
import type { GroupStage } from './group-setup';
import { type BracketMatch, type Result, legsToWin } from './tournament-bracket';

/*
 * A group's table (spec: group-tournaments, D10-D16, D35-D37), worked out from its results each time it's read. Players
 * are known by seat, never by name, so a renamed one keeps their results. Pure.
 */

export interface Seat {
  /** Numbered across all the tournament's groups. */
  seat: number;
  name: string;
}

export interface GroupMatch {
  match: BracketMatch;
  /** The seats of its players. */
  top: number;
  bottom: number;
  /** Whose turn it is to mark it, by the order of play. */
  marker: number;
}

/** A group with its matches, in the order they're played. */
export interface Group {
  name: string;
  /** Those still in it. */
  seats: Seat[];
  removed: Seat[];
  matches: GroupMatch[];
}

export interface GroupRow extends Seat {
  position: number;
  /** Level with another, shown as "2=". */
  isShared: boolean;
  played: number;
  won: number;
  lost: number;
  legDifference: number;
  points: number;
  /** Their 3-dart average over the matches a board scored, to 2 decimal places (D13). Null if there are none. */
  average: number | null;
  /** Level with others but for nearest the bull (D35). */
  isByBull: boolean;
  /** In a place that goes through, as the table stands. Not if they're level with someone who wouldn't be (D16). */
  isThrough: boolean;
}

/** 2 points for a win. No match can be drawn: best of is always odd. */
const POINTS = { win: 2, draw: null };

type TableRules = Pick<GroupStage, 'bestOf' | 'advancing' | 'totals' | 'bulls'>;

/**
 * Points, then leg difference, then the same in only the matches between those still level (D11); then 3-dart average, if
 * they all have one (D12); then nearest the bull, if that's been thrown for (D35).
 */
export function groupTable(group: Group, rules: TableRules): GroupRow[] {
  const { advancing, bulls } = rules;
  const separated = afterHeadToHead(group, rules)
    .flatMap(byAverage)
    .flatMap((level) => {
      const bull = bulls.find((order) => isSameSeats(order, level.map(({ player }) => player.seat)));
      if (bull === undefined) return [level.map((row) => ({ ...row, isByBull: false }))];
      return bull.map((seat) => [{ ...level.find(({ player }) => player.seat === seat)!, isByBull: true }]);
    });
  const rows = placeGroups(separated);
  return rows.map((row) => ({
    ...row.player,
    position: row.position,
    isShared: row.isShared,
    played: row.played,
    won: row.won,
    lost: row.lost,
    legDifference: row.gamesDifference,
    points: row.points,
    average: row.average,
    isByBull: row.isByBull,
    isThrough: lastPlace(rows, row) <= advancing,
  }));
}

/** Its players in order, those still level after head to head together (D11). */
function afterHeadToHead(group: Group, { bestOf, totals }: Pick<TableRules, 'bestOf' | 'totals'>) {
  const { seats, matches } = group;
  // A void match has no result.
  const played = matches.flatMap(({ match: { result }, top, bottom }) =>
    result === null ? [] : [{ homeId: String(top), awayId: String(bottom), score: legsOf(result, bestOf) }],
  );
  const records = standings(seats.map(({ seat, name }) => ({ teamId: String(seat), name })), played, POINTS).map((record) => {
    const player = seats.find(({ seat }) => String(seat) === record.teamId)!;
    return { ...record, player, average: averageOf(group, totals, player.seat) };
  });
  return groupBy(records, (a, b) => a.position - b.position);
}

/** Players still level, separated by their averages if they all have one (D12). */
function byAverage<Row extends { average: number | null }>(level: Row[]): Row[][] {
  if (level.some(({ average }) => average === null)) return [level];
  return groupBy(level, (a, b) => b.average! - a.average!);
}

/**
 * The seats level after head to head that averages separated, or some of them (D12), as the table has them, so that it can
 * say why they're in that order. None until every match is played: before that, most of those level haven't all met.
 */
export function averageSeats(group: Group, table: readonly GroupRow[], rules: Pick<TableRules, 'bestOf' | 'totals'>): number[][] {
  if (isLeftToPlay(group)) return [];
  return afterHeadToHead(group, rules)
    .filter((level) => byAverage(level).length > 1)
    .map((level) => table.filter(({ seat }) => level.some(({ player }) => player.seat === seat)).map(({ seat }) => seat));
}

const isLeftToPlay = ({ matches }: Group) => matches.some(({ match }) => match.state === 'ready');

/** Over the matches that count: not those against a player since removed. */
function averageOf({ matches }: Group, totals: GroupStage['totals'], seat: number): number | null {
  const scored = matches.flatMap(({ match, top, bottom }) => {
    const total = totals[match.index];
    if (total === undefined || match.state === 'void') return [];
    if (top === seat) return [total.top];
    return bottom === seat ? [total.bottom] : [];
  });
  const darts = scored.reduce((sum, [, thrown]) => sum + thrown, 0);
  if (darts === 0) return null;
  // Rounded here, so that those who look level are (D12).
  return Math.round((scored.reduce((sum, [score]) => sum + score, 0) * 300) / darts) / 100;
}

/** The same players, once each, in any order. */
export function isSameSeats(a: readonly number[], b: readonly number[]): boolean {
  const sorted = (seats: readonly number[]) => seats.toSorted((one, other) => one - other).join();
  return sorted(a) === sorted(b);
}

/** A walkover is a win by all the legs it takes, to nil (D14). */
function legsOf(result: Result, bestOf: number): { home: number; away: number } {
  if (!('walkover' in result)) return { home: result.top, away: result.bottom };
  const legs = legsToWin(bestOf);
  return result.walkover === 'top' ? { home: legs, away: 0 } : { home: 0, away: legs };
}

/** The lowest place that those sharing a row's position take up between them. */
function lastPlace(rows: readonly { position: number }[], { position }: { position: number }): number {
  return position + rows.filter((row) => row.position === position).length - 1;
}

/**
 * The seats level with each other in, or across, the places that go through, once every match is played: who's higher has
 * to be settled before there can be a knockout (D35, D36). That's so even if they all go through, as they'd meet
 * different opponents.
 */
export function levelSeats(group: Group, table: readonly GroupRow[], advancing: number): number[][] {
  if (isLeftToPlay(group)) return [];
  const positions = new Set(table.filter((row) => row.isShared && row.position <= advancing).map((row) => row.position));
  return [...positions].map((position) => table.filter((row) => row.position === position).map((row) => row.seat));
}
