import { type StandingsRow, standings } from '@dartsy/shared/standings';
import { type BracketMatch, type Result, legsToWin } from './tournament-bracket';

/*
 * A group's table (spec: group-tournaments, D10, D11, D14, D36), worked out from its results each time it's read. Players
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
}

/** A group with its matches, in the order they're played. */
export interface Group {
  name: string;
  seats: Seat[];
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
  /** In a place that goes through, as the table stands. Not if they're level with someone who wouldn't be (D16). */
  isThrough: boolean;
}

/** 2 points for a win. No match can be drawn: best of is always odd. */
const POINTS = { win: 2, draw: null };

/** Points, then leg difference, then the same in only the matches between those still level (D11). */
export function groupTable({ seats, matches }: Group, bestOf: number, advancing: number): GroupRow[] {
  const played = matches.flatMap(({ match: { result }, top, bottom }) =>
    result === null ? [] : [{ homeId: String(top), awayId: String(bottom), score: legsOf(result, bestOf) }],
  );
  const rows = standings(seats.map(({ seat, name }) => ({ teamId: String(seat), name })), played, POINTS);
  return rows.map((row) => ({
    ...seats.find(({ seat }) => String(seat) === row.teamId)!,
    position: row.position,
    isShared: row.isShared,
    played: row.played,
    won: row.won,
    lost: row.lost,
    legDifference: row.gamesDifference,
    points: row.points,
    isThrough: lastPlace(rows, row) <= advancing,
  }));
}

/** A walkover is a win by all the legs it takes, to nil (D14). */
function legsOf(result: Result, bestOf: number): { home: number; away: number } {
  if (!('walkover' in result)) return { home: result.top, away: result.bottom };
  const legs = legsToWin(bestOf);
  return result.walkover === 'top' ? { home: legs, away: 0 } : { home: 0, away: legs };
}

/** The lowest place that those sharing a row's position take up between them. */
function lastPlace(rows: readonly StandingsRow[], { position }: StandingsRow): number {
  return position + rows.filter((row) => row.position === position).length - 1;
}

/**
 * The seats level with each other in, or across, the places that go through, once every match is played: who's higher has
 * to be settled before there can be a knockout (D35, D36). That's so even if they all go through, as they'd meet
 * different opponents.
 */
export function levelSeats({ matches }: Group, table: readonly GroupRow[], advancing: number): number[][] {
  if (matches.some(({ match }) => match.result === null)) return [];
  const positions = new Set(table.filter((row) => row.isShared && row.position <= advancing).map((row) => row.position));
  return [...positions].map((position) => table.filter((row) => row.position === position).map((row) => row.seat));
}
