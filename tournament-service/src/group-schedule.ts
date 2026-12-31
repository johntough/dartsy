import type { Marker } from './group-setup';
import { groupTable, isSameSeats, levelSeats } from './group-table';
import { goneOut, naturalMarker, seatsByMatch } from './markers';
import { type Scoring, boardNumbers } from './tournament-bracket';
import { type GroupTournament, groupsOf, isGroupMatch, matchesOf } from './tournament-matches';
import { type Destination, moveMatch, stillReady } from './tournament-schedule';

/*
 * Which match is on which board, and who marks it, in a tournament with groups (spec: group-tournaments, D17-D20, D34,
 * D41-D45). Group n plays on board n, in order; once a group has finished, the director can send its board another group's
 * matches; and the knockout's go to any free board, as in tournament-schedule.ts. Nobody is ever on two boards at once, to
 * play or to mark. Pure, and run in every save.
 */

/** Everything a change to the results decides, brought up to date: what was recorded about them, then the boards. */
export function refreshGroups(tournament: GroupTournament): GroupTournament {
  return fillBoards(checkMarkers(leaveBoards(refreshRecords(tournament))));
}

function refreshRecords(tournament: GroupTournament): GroupTournament {
  const { groupStage, results, scoring } = tournament;
  const { finished, totals, markers } = groupStage;
  const hasResult = (index: number) => results[index] !== null;
  const stillFinished = finished.filter(hasResult);
  const nowFinished = results.flatMap((_, index) => (hasResult(index) && !finished.includes(index) ? [index] : []));
  const current = {
    ...groupStage,
    finished: [...stillFinished, ...nowFinished],
    // Gone once a result a board gave is replaced by hand.
    totals: Object.fromEntries(Object.entries(totals).filter(([index]) => scoring.scored.includes(Number(index)))),
  };
  // A bull decides only the tie it was thrown for (D37).
  const level = groupsOf(current, results).flatMap((group) => levelSeats(group, groupTable(group, { ...current, bulls: [] }), current.advancing));
  const bulls = groupStage.bulls.filter((bull) => level.some((seats) => isSameSeats(seats, bull)));
  const decided = { ...tournament, groupStage: { ...current, bulls } };
  // A knockout match that lost its players will have other markers when it has some again.
  const matches = matchesOf(decided);
  const kept = Object.entries(markers).filter(([index]) => matches[Number(index)]!.state !== 'waiting');
  return { ...decided, groupStage: { ...decided.groupStage, markers: Object.fromEntries(kept) } };
}

function leaveBoards(tournament: GroupTournament): GroupTournament {
  return { ...tournament, scoring: { ...tournament.scoring, ...stillReady(matchesOf(tournament), tournament.scoring) } };
}

/** Finds others for the matches on boards whose marker is now playing, or was removed, or that have none. */
function checkMarkers(tournament: GroupTournament): GroupTournament {
  return onBoards(tournament).reduce(findMarker, tournament);
}

function fillBoards(tournament: GroupTournament): GroupTournament {
  return boardNumbers(tournament.scoring.boardCount).reduce((changed, board) => {
    if (Object.values(changed.scoring.schedule).some((entry) => entry.board === board)) return changed;
    // Marking is being somewhere too (D41).
    const busy = [...seatsPlaying(changed), ...seatsMarking(changed)];
    const seats = seatsByMatch(changed);
    const index = queueFor(changed, board).find((next) => !seats[next]!.some((seat) => busy.includes(seat)));
    if (index === undefined) return changed;
    const schedule = { ...changed.scoring.schedule, [index]: { board, state: 'waiting' as const } };
    return findMarker({ ...changed, scoring: { ...changed.scoring, schedule } }, index);
  }, tournament);
}

/** The matches a board could have next, in order: its own group's, or the knockout's. Not those held, or on a board. */
function queueFor(tournament: GroupTournament, board: number): number[] {
  const { scoring, groupStage, results } = tournament;
  // There can be more boards than groups, once the groups have finished.
  const own = groupsOf(groupStage, results)[board - 1];
  return matchesOf(tournament)
    .filter(({ state, index }) => state === 'ready' && !(index in scoring.schedule) && !scoring.held.includes(index))
    .map(({ index }) => index)
    .filter((index) => !isGroupMatch(tournament, index) || own?.matches.some(({ match }) => match.index === index));
}

/** The board of a group match's own group. */
function boardOf({ groupStage, results }: GroupTournament, index: number): number {
  return groupsOf(groupStage, results).findIndex(({ matches }) => matches.some(({ match }) => match.index === index)) + 1;
}

/** What a board's group plays after the match it has, skipping anyone playing elsewhere (D28, D46). None in the knockout. */
export function nextOnBoard(tournament: GroupTournament, board: number): number | undefined {
  const elsewhere = seatsPlaying(tournament, onBoards(tournament).filter((index) => tournament.scoring.schedule[index]!.board !== board));
  const seats = seatsByMatch(tournament);
  return queueFor(tournament, board).find(
    (index) => isGroupMatch(tournament, index) && !seats[index]!.some((seat) => elsewhere.includes(seat)),
  );
}

/** Gives a match on a board its marker, if it hasn't a free one: whoever it falls to, or else a substitute (D41). */
function findMarker(tournament: GroupTournament, index: number): GroupTournament {
  const { markers } = tournament.groupStage;
  const busy = [...seatsPlaying(tournament), ...seatsMarking(tournament, index)];
  if (isMarkerFree(tournament, markers[index], busy)) return tournament;
  const natural = naturalMarker(tournament, index);
  const isNatural = isMarkerFree(tournament, natural, busy);
  return withMarker(tournament, index, isNatural ? natural : substitutes(tournament, index).find((seat) => isMarkerFree(tournament, seat, busy)));
}

/**
 * Who else could mark a match, best first. In the knockout, whoever went out last. In a group, someone from it who isn't in
 * its next match, then whoever has marked least. Nobody for a match moved to another board: the director finds them (D42).
 */
function substitutes(tournament: GroupTournament, index: number): number[] {
  const { groupStage, results, scoring } = tournament;
  if (!isGroupMatch(tournament, index)) return goneOut(tournament);
  const { board } = scoring.schedule[index]!;
  if (boardOf(tournament, index) !== board) return [];
  const [next] = queueFor(tournament, board);
  const seats = seatsByMatch(tournament);
  const isNext = (seat: number) => next !== undefined && seats[next]!.includes(seat);
  const marked = (seat: number) => Object.values(groupStage.markers).filter((marker) => marker === seat).length;
  return groupsOf(groupStage, results)
    [board - 1]!.seats.map(({ seat }) => seat)
    .toSorted((a, b) => Number(isNext(a)) - Number(isNext(b)) || marked(a) - marked(b));
}

function isMarkerFree({ groupStage }: GroupTournament, marker: Marker | undefined, busy: readonly (Marker | undefined)[]): boolean {
  if (marker === undefined) return false;
  // There can be any number of volunteers.
  return marker === 'volunteer' || !(busy.includes(marker) || groupStage.removed.includes(marker));
}

function withMarker(tournament: GroupTournament, index: number, marker: Marker | undefined): GroupTournament {
  const { [index]: _, ...others } = tournament.groupStage.markers;
  const markers = marker === undefined ? others : { ...others, [index]: marker };
  return { ...tournament, groupStage: { ...tournament.groupStage, markers } };
}

const onBoards = ({ scoring }: GroupTournament) => Object.keys(scoring.schedule).map(Number);

/** The players of the matches on boards, waiting or live. */
function seatsPlaying(tournament: GroupTournament, indexes = onBoards(tournament)): number[] {
  const seats = seatsByMatch(tournament);
  return indexes.flatMap((index) => seats[index]!);
}

/** The markers of the matches on boards, but for one of them. Undefined for a match without. */
function seatsMarking(tournament: GroupTournament, except?: number): (Marker | undefined)[] {
  return onBoards(tournament)
    .filter((index) => index !== except)
    .map((index) => tournament.groupStage.markers[index]);
}

/**
 * The director moves a ready match, as in any tournament scored on boards, but that a group match has its own rules for
 * boards. It keeps its marker only if they aren't marking another by now (D42). Undefined if it can't go there. The result
 * still needs refreshing.
 */
export function moveInGroups(tournament: GroupTournament, index: number, to: Destination): GroupTournament | undefined {
  const scoring =
    typeof to === 'object' && isGroupMatch(tournament, index) ? sendToBoard(tournament, index, to.board) : moveMatch(tournament.scoring, index, to);
  if (scoring === undefined) return undefined;
  const moved = { ...tournament, scoring };
  return isMarkerFree(moved, moved.groupStage.markers[index], seatsMarking(moved, index)) ? moved : withMarker(moved, index, undefined);
}

/**
 * A group match goes to its own group's board, ahead of any waiting there, or to one whose group has finished (D18, D19).
 * Not if that board is busy, or a player is on another (D34). A player who's marking can be called away, as in a group of 4
 * nobody else could play.
 */
function sendToBoard(tournament: GroupTournament, index: number, board: number): Scoring | undefined {
  const { scoring, groupStage, results } = tournament;
  if (scoring.schedule[index]?.state === 'live' || board > scoring.boardCount) return undefined;
  const there = onBoards(tournament).find((other) => scoring.schedule[other]!.board === board);
  if (boardOf(tournament, index) === board) {
    if (there !== undefined && scoring.schedule[there]!.state === 'live') return undefined;
  } else {
    const isPlaying = groupsOf(groupStage, results)[board - 1]?.matches.some(({ match }) => match.state === 'ready') === true;
    if (there !== undefined || isPlaying) return undefined;
  }
  const others = Object.entries(scoring.schedule).filter(([other]) => Number(other) !== index && Number(other) !== there);
  const playing = seatsPlaying(tournament, others.map(([other]) => Number(other)));
  if (seatsByMatch(tournament)[index]!.some((seat) => playing.includes(seat))) return undefined;
  const schedule = { ...Object.fromEntries(others), [index]: { board, state: 'waiting' as const } };
  return { ...scoring, schedule, held: scoring.held.filter((other) => other !== index) };
}

/** The director chooses a ready match's marker (D45). Undefined if they can't mark it: they're playing, marking or removed. */
export function chooseMarker(tournament: GroupTournament, index: number, marker: Marker): GroupTournament | undefined {
  const busy = [...seatsByMatch(tournament)[index]!, ...seatsPlaying(tournament), ...seatsMarking(tournament, index)];
  return isMarkerFree(tournament, marker, busy) ? withMarker(tournament, index, marker) : undefined;
}
