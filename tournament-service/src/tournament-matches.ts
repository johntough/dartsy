import { ORDER_OF_PLAY } from './group-draw';
import { type GroupStage, knockoutSize } from './group-setup';
import { type Group, type Seat, groupTable, levelSeats } from './group-table';
import { knockoutPlaces } from './knockout-places';
import {
  type BracketMatch,
  type Scoring,
  type Side,
  type StoredTournament,
  type TournamentStatus,
  bestOfForRound,
  bracketMatches,
  canChangeResult,
  locate,
  outcome,
  roundCount,
  roundName,
  toMatch,
} from './tournament-bracket';

/*
 * Every match of a tournament, whether it's a knockout or groups and then a knockout (spec: group-tournaments, Data model).
 * The knockout's matches always come first, numbered as tournament-bracket.ts has them, and the groups' follow: Group 1's in
 * the order they're played, then Group 2's. So a match keeps its number throughout, and the bracket's arithmetic is the
 * same for both. The knockout's first round is worked out from the tables, and never stored. Pure.
 */

/** A tournament with groups. It's always scored on boards. */
export type GroupTournament = StoredTournament & { groupStage: GroupStage; scoring: Scoring };

export function hasGroups(tournament: StoredTournament): tournament is GroupTournament {
  return tournament.groupStage !== undefined;
}

/** Its groups, with their matches. None before the draw. */
export function groupsOf(stage: GroupStage, results: StoredTournament['results']): Group[] {
  let firstSeat = 0;
  let firstMatch = knockoutSize(stage) - 1;
  return stage.groups.map((names, group) => {
    const seats = names.map((name, place) => ({ seat: firstSeat + place, name }));
    const isRemoved = ({ seat }: Seat) => stage.removed.includes(seat);
    const matches = ORDER_OF_PLAY[names.length]!.map(([a, b, c], i) => {
      const [top, bottom] = [seats[a]!, seats[b]!];
      const index = firstMatch + i;
      const match = toMatch(index, top.name, bottom.name, results[index]!);
      const counted = isRemoved(top) || isRemoved(bottom) ? { ...match, result: null, winner: null, state: 'void' as const } : match;
      return { match: counted, top: top.seat, bottom: bottom.seat, marker: seats[c]!.seat };
    });
    firstSeat += seats.length;
    firstMatch += matches.length;
    return { name: `Group ${group + 1}`, seats: seats.filter((seat) => !isRemoved(seat)), removed: seats.filter(isRemoved), matches };
  });
}

/** Whether none of a group's matches are left to play. */
function isPlayed({ matches }: Group): boolean {
  return matches.every(({ match }) => match.state !== 'ready');
}

/**
 * Who's on each line of the knockout after the groups: undefined until every group match has a result and nobody who goes
 * through is level with anyone (D13, D23).
 */
export function knockoutSeats(stage: GroupStage, results: StoredTournament['results']): Seat[] | undefined {
  const { advancing, groupCount } = stage;
  const groups = groupsOf(stage, results);
  const tables = groups.map((group) => groupTable(group, stage));
  const isDecided = (group: Group, i: number) =>
    isPlayed(group) && levelSeats(group, tables[i]!, advancing).length === 0;
  if (groups.length === 0 || !groups.every(isDecided)) return undefined;
  return knockoutPlaces(groupCount, advancing).map(({ group, place }) => tables[group]![place]!);
}

/** The knockout's matches: none before the draw, nor until its groups are decided. */
export function knockoutOf({ groupStage, lines, results }: StoredTournament): BracketMatch[] {
  if (groupStage === undefined) return bracketMatches(lines, results);
  return bracketMatches((knockoutSeats(groupStage, results) ?? []).map(({ name }) => name), results);
}

/** The number of lines in the knockout, whether or not they're known yet. */
export function bracketSizeOf({ groupStage, lines }: StoredTournament): number {
  return groupStage === undefined ? lines.length : knockoutSize(groupStage);
}

/** Every match, by its number: none before the draw. The knockout's are waiting until its groups are decided. */
export function matchesOf(tournament: StoredTournament): BracketMatch[] {
  const { groupStage, results } = tournament;
  const knockout = knockoutOf(tournament);
  if (groupStage === undefined || groupStage.groups.length === 0) return knockout;
  const waiting = () => Array.from({ length: knockoutSize(groupStage) - 1 }, (_, index) => toMatch(index, null, null, null));
  return [
    ...(knockout.length === 0 ? waiting() : knockout),
    ...groupsOf(groupStage, results).flatMap(({ matches }) => matches.map(({ match }) => match)),
  ];
}

/** Whether a match's number is a group match's. */
export function isGroupMatch(tournament: StoredTournament, index: number): boolean {
  return tournament.groupStage !== undefined && index >= bracketSizeOf(tournament) - 1;
}

/** Its status, and its winner once there is one. In progress during the groups, though there's no bracket yet. */
export function outcomeOf(tournament: StoredTournament): { status: TournamentStatus; champion: string | null } {
  const { status, champion } = outcome(knockoutOf(tournament));
  const isInGroups = status === 'upcoming' && tournament.groupStage !== undefined && tournament.groupStage.groups.length > 0;
  return isInGroups ? { status: 'inProgress', champion } : { status, champion };
}

/** The round a match is in, or its group and its place in the order of play (D21), and what it's the best of. */
export function placeOf(tournament: StoredTournament, index: number): { round: string; bestOf: number } {
  const { groupStage, results, format } = tournament;
  if (isGroupMatch(tournament, index)) {
    const { name, matches } = groupsOf(groupStage!, results).find((group) => group.matches.some(({ match }) => match.index === index))!;
    const number = matches.findIndex(({ match }) => match.index === index) + 1;
    return { round: `${name} · Match ${number} of ${matches.length}`, bestOf: groupStage!.bestOf };
  }
  const size = bracketSizeOf(tournament);
  const { round } = locate(index, size);
  return { round: roundName(round, roundCount(size)), bestOf: bestOfForRound(format, round, roundCount(size)) };
}

/** Whether every group match has been played. A knockout alone has none to wait for. */
export function areGroupsPlayed(tournament: StoredTournament): boolean {
  if (tournament.groupStage === undefined) return true;
  const groups = groupsOf(tournament.groupStage, tournament.results);
  return groups.length > 0 && groups.every(isPlayed);
}

/**
 * Whether a match's result may be entered, changed or cleared. In a group, until the first knockout match has started,
 * as it can change who's in it (D24), and not if a player was removed; in the knockout, as in any other (canChangeResult).
 */
export function mayChangeResult(tournament: StoredTournament, index: number): boolean {
  const matches = matchesOf(tournament);
  if (isGroupMatch(tournament, index)) return matches[index]!.state !== 'void' && !hasKnockoutStarted(tournament);
  return canChangeResult(matches.slice(0, bracketSizeOf(tournament) - 1), index);
}

/** From when nothing about its groups can change (D15, D24, D37). */
export function hasKnockoutStarted(tournament: StoredTournament): boolean {
  return knockoutOf(tournament).some((match) => match.result !== null || tournament.scoring?.schedule[match.index]?.state === 'live');
}

/** A player's matches in their group that count, before `first`, their first in the knockout, and the side they were on in each. */
export function groupRun(tournament: StoredTournament, first: { match: BracketMatch; side: Side }): { match: BracketMatch; side: Side; round: string }[] {
  const { groupStage, results } = tournament;
  if (groupStage === undefined) return [];
  // They can't be in a knockout before it's decided, and it has no byes, so their first match is in its first round.
  const { seat } = knockoutSeats(groupStage, results)![2 * first.match.index + (first.side === 'top' ? 0 : 1)]!;
  return groupsOf(groupStage, results).flatMap(({ name, matches }) =>
    matches
      .filter(({ match, top, bottom }) => match.state === 'played' && (top === seat || bottom === seat))
      .map(({ match, top }) => ({ match, side: top === seat ? 'top' : 'bottom', round: name })),
  );
}
