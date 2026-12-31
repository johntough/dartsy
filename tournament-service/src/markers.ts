import type { Marker } from './group-setup';
import { type Seat, groupTable } from './group-table';
import { type BracketMatch, locate, roundCount, roundName, roundStart } from './tournament-bracket';
import type { GroupTournament } from './tournament-matches';
import { bracketSizeOf, groupsOf, isGroupMatch, knockoutOf, matchesOf } from './tournament-matches';

/*
 * Who marks each match (spec: group-tournaments, D38-D46). A group's is set by its order of play; in the knockout it's
 * someone who has gone out. This says who it should be; group-schedule.ts picks another when they aren't free. Pure.
 */

/** A match's marker, as it's shown. */
export type MarkerView =
  | ({ kind: 'player' } & Seat)
  | { kind: 'volunteer' }
  /** On a board, with nobody free: the director finds a volunteer (D42). */
  | { kind: 'needed' }
  /** Not known until that round's matches finish: the loser of the later of the two that lead to this one (D40). */
  | { kind: 'loserOf'; round: string };

/** The seats of every match's players, by its number: -1 for one who isn't known yet. */
export function seatsByMatch(tournament: GroupTournament): number[][] {
  const names = tournament.groupStage.groups.flat();
  return matchesOf(tournament).map(({ top, bottom }) => [top, bottom].map((name) => names.indexOf(name!)));
}

/** Who marks a match if they're free, and nobody has chosen otherwise. Undefined if there's nobody it falls to. */
export function naturalMarker(tournament: GroupTournament, index: number): number | undefined {
  const { groupStage, results } = tournament;
  if (isGroupMatch(tournament, index)) {
    const { marker } = groupsOf(groupStage, results).flatMap(({ matches }) => matches).find(({ match }) => match.index === index)!;
    return groupStage.removed.includes(marker) ? undefined : marker;
  }
  const size = bracketSizeOf(tournament);
  const { round, position } = locate(index, size);
  if (round === 0) return groupBottoms(tournament)[index];
  const first = roundStart(round - 1, size) + 2 * position;
  // Whoever lost the one that finished last, so the first loser gets the break; unless that was by a walkover (D44).
  return lastLosers(tournament).find(({ from }) => from === first || from === first + 1)?.seat;
}

/** Everyone who's out and can be asked to mark, whoever went out last first: the knockout's losers, then the groups'. */
export function goneOut(tournament: GroupTournament): number[] {
  return [...lastLosers(tournament).map(({ seat }) => seat), ...lastPlayedFirst(tournament, outInGroups(tournament).flat())];
}

/** The bottom player of each group (D39), those whose last match finished latest first: the others get the break. */
function groupBottoms(tournament: GroupTournament): number[] {
  return lastPlayedFirst(tournament, outInGroups(tournament).flatMap((seats) => seats.slice(-1)));
}

/** The seats in each group that didn't go through, in table order. The groups must be decided. */
function outInGroups({ groupStage, results }: GroupTournament): number[][] {
  return groupsOf(groupStage, results).map((group) => groupTable(group, groupStage).slice(groupStage.advancing).map(({ seat }) => seat));
}

function lastPlayedFirst({ groupStage, results }: GroupTournament, seats: readonly number[]): number[] {
  const matches = groupsOf(groupStage, results).flatMap((group) => group.matches);
  const lastPlayed = (seat: number) =>
    Math.max(...matches.filter(({ top, bottom }) => top === seat || bottom === seat).map(({ match }) => groupStage.finished.indexOf(match.index)));
  return seats.toSorted((a, b) => lastPlayed(b) - lastPlayed(a));
}

/** The losers of the knockout's matches, last to finish first, and which match it was. Not by walkover: they may have left. */
function lastLosers(tournament: GroupTournament): { seat: number; from: number }[] {
  const { groups, finished } = tournament.groupStage;
  const names = groups.flat();
  const knockout = knockoutOf(tournament);
  return finished
    .toReversed()
    .flatMap((index) => knockout[index] ?? [])
    .filter(({ result }) => !('walkover' in result!))
    .map(({ index, winner, top, bottom }) => ({ seat: names.indexOf((winner === 'top' ? bottom : top)!), from: index }));
}

/** Null if there's nobody yet, or nobody was recorded for a match that has finished. */
export function markerView(tournament: GroupTournament, match: BracketMatch): MarkerView | null {
  const { groupStage, scoring } = tournament;
  const stored = groupStage.markers[match.index];
  if (stored !== undefined) return shown(tournament, stored);
  if (scoring.schedule[match.index] !== undefined) return { kind: 'needed' };
  if (match.state === 'waiting') {
    const size = bracketSizeOf(tournament);
    return { kind: 'loserOf', round: roundName(locate(match.index, size).round - 1, roundCount(size)) };
  }
  const planned = match.state === 'ready' ? naturalMarker(tournament, match.index) : undefined;
  return planned === undefined ? null : shown(tournament, planned);
}

function shown({ groupStage }: GroupTournament, marker: Marker): MarkerView {
  return marker === 'volunteer' ? { kind: 'volunteer' } : { kind: 'player', seat: marker, name: groupStage.groups.flat()[marker]! };
}
