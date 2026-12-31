import { type BracketMatch, type BracketRound, type Group, type GroupRow, type Marker, type Seat, type Tournament, tournamentPath } from "@/lib/tournament";
import { type BoardChoice, boardChoices, boardNumbers, isLive, matchOnBoard, resultLock } from "@/lib/tournament-boards";

/*
 * A tournament with groups before its knockout (spec: group-tournaments), as its screens show it. tournament-service works
 * out the tables, who goes through, who marks and what's next; these say where each match is shown, and what to offer.
 */

type Staged = Pick<Tournament, "groupStage" | "rounds">;

/** What's shown of one once it's drawn (D26). */
export const TOURNAMENT_TABS = ["groups", "now", "knockout"] as const;

export type TournamentTab = (typeof TOURNAMENT_TABS)[number];

export const isTournamentTab = (value: string | null): value is TournamentTab => TOURNAMENT_TABS.some((tab) => tab === value);

export const tabPath = (tournamentId: string, tab: TournamentTab) => `${tournamentPath(tournamentId)}&tab=${tab}`;

/** A group's own page (D47, D49). The first is 1. */
export const groupPath = (tournamentId: string, group: number) => `${tournamentPath(tournamentId)}&group=${group}`;

/** The groups, each as a round of its matches. None for a knockout alone. */
export function groupRounds({ groupStage }: Pick<Tournament, "groupStage">): BracketRound[] {
  if (groupStage === undefined) return [];
  return groupStage.groups.map(({ name, matches }) => ({ name, bestOf: groupStage.bestOf, matches }));
}

/** Every match there is, by group and then by the knockout's rounds. */
export function allRounds(tournament: Staged): BracketRound[] {
  return [...groupRounds(tournament), ...tournament.rounds];
}

const isGroupMatch = (tournament: Staged, { index }: BracketMatch) =>
  groupRounds(tournament).some(({ matches }) => matches.some((match) => match.index === index));

const isLeft = ({ state }: BracketMatch) => state === "ready";

/** Whether every group match has been played. So it is for a knockout alone. */
export function areGroupsPlayed(tournament: Pick<Tournament, "groupStage">): boolean {
  return !groupRounds(tournament).some(({ matches }) => matches.some(isLeft));
}

/** Where it opens: on the groups until they've been played (D26). */
export function openingTab(tournament: Pick<Tournament, "groupStage">): TournamentTab {
  return areGroupsPlayed(tournament) ? "knockout" : "groups";
}

/** Why there's no knockout yet (D23). */
export function knockoutWait({ groups }: { groups: readonly Group[] }): string {
  const undecided = groups.filter(({ level }) => level.length > 0).map(({ name }) => name);
  if (undecided.length > 0) return `Waiting for nearest the bull in ${listed(undecided)}.`;
  return "The knockout draw will be shown once every group match has been played.";
}

/** "Ann", "Ann and Bob", "Ann, Bob and Cat". */
export function listed(names: readonly string[]): string {
  return names.length < 2 ? names.join() : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** What's said under a group's table: who averages separated, who has to throw for the bull, who has, and who was removed (D12, D15, D35). */
export function tableNotes({ table, level, byAverage, removed }: Pick<Group, "table" | "level" | "byAverage" | "removed">): string[] {
  const nameOf = (seat: number) => table.find((row) => row.seat === seat)!.name;
  const byBull = table.filter(({ isByBull }) => isByBull).map(({ name }) => name);
  return [
    ...byAverage.map((seats) => `Level after head to head, so separated by 3-dart average: ${listed(seats.map(nameOf))}.`),
    ...level.map((seats) => `Nearest the bull needed: ${listed(seats.map(nameOf))}.`),
    ...(byBull.length > 0 ? [`Decided by nearest the bull: ${listed(byBull)}.`] : []),
    ...removed.map(({ name }) => `${name} was removed. None of their matches count.`),
  ];
}

/** "54.20", or a dash without one (D13). */
export const averageText = ({ average }: Pick<GroupRow, "average">) => (average === null ? "–" : average.toFixed(2));

/** A group's matches still to play, any being played first, then in order; and those played, the latest first (D47). */
export function groupMatches({ matches, finished }: Pick<Group, "matches" | "finished">): { fixtures: BracketMatch[]; results: BracketMatch[] } {
  const left = matches.filter(isLeft);
  return {
    fixtures: [...left.filter(isLive), ...left.filter((match) => !isLive(match))],
    results: finished.toReversed().flatMap((index) => matches.filter((match) => match.index === index)),
  };
}

/** A match, and the round or group it's in. */
export interface PlacedMatch {
  round: BracketRound;
  match: BracketMatch;
}

/** A board's part of On now (D28). `idle` says why it has nothing to play, if it hasn't. */
export interface BoardNow {
  board: number;
  live: PlacedMatch | null;
  next: PlacedMatch | null;
  idle: string | null;
}

/** Each open board, and a closed one still playing its last match. */
export function boardsNow(tournament: Pick<Tournament, "groupStage" | "rounds" | "scoring">): BoardNow[] {
  const rounds = allRounds(tournament);
  const placed = rounds.flatMap((round) => round.matches.map((match) => ({ round, match })));
  const open = boardNumbers(tournament.scoring?.boardCount ?? 0);
  const closing = placed.flatMap(({ match: { schedule } }) => (schedule?.state === "live" && !open.includes(schedule.board) ? [schedule.board] : []));
  return [...open, ...closing.toSorted((a, b) => a - b)].map((board) => {
    const here = matchOnBoard(rounds, board);
    const nextIndex = here !== undefined && !isLive(here) ? here.index : tournament.groupStage?.groups[board - 1]?.next;
    const find = (index: number | null | undefined) => placed.find(({ match }) => match.index === index) ?? null;
    const live = here !== undefined && isLive(here) ? find(here.index) : null;
    const next = find(nextIndex);
    return { board, live, next, idle: live === null && next === null ? idleText(tournament, board) : null };
  });
}

function idleText(tournament: Staged, board: number): string {
  const group = tournament.groupStage?.groups[board - 1];
  if (!areGroupsPlayed(tournament) && group !== undefined) {
    const left = group.matches.filter(isLeft);
    if (left.length === 0) return `${group.name} has finished.`;
    return isAllHeld(left) ? "Its matches are on hold." : "Waiting for a result on another board.";
  }
  if (tournament.rounds.length === 0) return "Waiting for the knockout.";
  // While any match is waiting for its players, the final is.
  return tournament.rounds.at(-1)!.matches[0]!.state === "waiting" ? "Waiting for a result." : "No more matches.";
}

const isHeld = ({ schedule }: BracketMatch) => schedule?.state === "held";

const isAllHeld = (matches: readonly BracketMatch[]) => matches.every(isHeld);

/** The knockout's matches that are ready but aren't on a board (D28). */
export function waitingForBoard({ rounds }: Pick<Tournament, "rounds">): PlacedMatch[] {
  return rounds.flatMap((round) => round.matches.filter((match) => isLeft(match) && match.schedule === null).map((match) => ({ round, match })));
}

/** Every match on hold, the groups' and the knockout's, as nothing else says where they went (D28). */
export function heldMatches(tournament: Staged): PlacedMatch[] {
  return allRounds(tournament).flatMap((round) => round.matches.filter(isHeld).map((match) => ({ round, match })));
}

/** Who marks a match, or null when there's nothing to say (D46). */
export function markerText(marker: Marker | null | undefined): string | null {
  switch (marker?.kind) {
    case "player":
      return `Marker: ${marker.name}`;
    case "volunteer":
      return "Marker: a volunteer";
    case "needed":
      return "Marker needed";
    case "loserOf":
      return `Marker: loser of the later ${oneOf(marker.round)}`;
    default:
      return null;
  }
}

/** Who's due to mark a match, until it starts: then it's no longer news (D46). For the draw. */
export const markerDue = (match: BracketMatch) => (isLive(match) || match.state === "played" ? null : markerText(match.marker));

/** One match of a round: "Quarter-finals" is a "quarter-final", and "Last 16" a "last 16 match". */
function oneOf(round: string): string {
  const name = round.toLowerCase();
  return name.endsWith("s") ? name.slice(0, -1) : `${name} match`;
}

/** What stops a result being entered or changed: as in any bracket; or for a group's, that the knockout has started (D24). */
export function matchLock(tournament: Staged, match: BracketMatch): ReturnType<typeof resultLock> | "knockoutStarted" {
  if (!isGroupMatch(tournament, match)) return resultLock(tournament.rounds, match);
  if (isLive(match)) return "live";
  return hasKnockoutStarted(tournament) ? "knockoutStarted" : null;
}

/** From when nothing about the groups can change (D15, D24, D37). */
const hasKnockoutStarted = ({ rounds }: Pick<Tournament, "rounds">) =>
  rounds.some(({ matches }) => matches.some((match) => match.result !== null || isLive(match)));

/**
 * The boards a match can be moved to. A group's goes to its own board, ahead of any waiting there, or to a free one whose
 * group has finished; and nowhere while either player is on another board (D18, D19, D34).
 */
export function movesFor(tournament: Pick<Tournament, "groupStage" | "rounds" | "scoring">, match: BracketMatch): (BoardChoice & { swaps: boolean })[] {
  if (!isGroupMatch(tournament, match)) {
    return boardChoices(tournament, match).map((choice) => ({ ...choice, swaps: match.schedule?.state === "waiting" }));
  }
  const rounds = allRounds(tournament);
  const isPlayer = (name: string | null) => name === match.top || name === match.bottom;
  return boardChoices({ rounds, scoring: tournament.scoring }, match)
    .filter(({ board, waiting }) => {
      const group = tournament.groupStage!.groups[board - 1];
      const isOwn = group?.matches.some(({ index }) => index === match.index) === true;
      if (!isOwn && (waiting !== null || group?.matches.some(isLeft) === true)) return false;
      const others = rounds
        .flatMap(({ matches }) => matches)
        .filter((other) => other.schedule !== null && other.schedule.state !== "held" && other.index !== match.index && other.index !== waiting?.index);
      return !others.some(({ top, bottom }) => isPlayer(top) || isPlayer(bottom));
    })
    .map((choice) => ({ ...choice, swaps: false }));
}

/** The group a match is in, from its round as a board or a viewer is told it: 2 for "Group 2 · Match 4 of 15". */
export function groupOfRound(round: string | undefined): number | null {
  const number = round?.match(/^Group (\d)/)?.[1];
  return number === undefined ? null : Number(number);
}

/** Players of a group level but for nearest the bull (D35): in the order they finished in, if it's been thrown for. */
export interface BullTie {
  /** From 1. */
  group: number;
  name: string;
  players: Seat[];
  isDecided: boolean;
}

/** What nearest the bull can be recorded for, or changed: until the knockout starts (D37). */
export function bullTies(tournament: Staged): BullTie[] {
  const { groupStage } = tournament;
  if (groupStage === undefined || hasKnockoutStarted(tournament)) return [];
  return groupStage.groups.flatMap(({ name, table, level, bulls }, i) => {
    const tie = (isDecided: boolean) => (seats: readonly number[]) => ({
      group: i + 1,
      name,
      players: table.filter(({ seat }) => seats.includes(seat)).map(toSeat),
      isDecided,
    });
    return [...level.map(tie(false)), ...bulls.map(tie(true))];
  });
}

/** What tells one tie from another, whatever order its players are in. */
export const tieKey = ({ players }: Pick<BullTie, "players">) =>
  players
    .map(({ seat }) => seat)
    .toSorted((a, b) => a - b)
    .join();

const toSeat = ({ seat, name }: Seat): Seat => ({ seat, name });

/**
 * Who can be removed from a group, numbered from 1 (D15): nobody once the knockout has started, or if too few would be left
 * to go through. Someone in a live match can be once it's stopped.
 */
export function removablePlayers(tournament: Staged, group: number): (Seat & { isPlaying: boolean })[] {
  const { groupStage } = tournament;
  const { table, matches } = groupStage!.groups[group - 1]!;
  if (hasKnockoutStarted(tournament) || table.length <= groupStage!.advancing) return [];
  const playing = matches.filter(isLive).flatMap(({ top, bottom }) => [top, bottom]);
  return table.map((row) => ({ ...toSeat(row), isPlaying: playing.includes(row.name) }));
}

/** Whether who marks a match can be chosen: until it ends (D45). */
export const hasMarkerChoice = ({ groupStage }: Pick<Tournament, "groupStage">, match: BracketMatch) => groupStage !== undefined && isLeft(match);

/**
 * Who else could mark a match, by group, its own group first (D42, D45): anyone who isn't playing in it, or playing or
 * marking on any board, waiting or live.
 */
export function markerChoices(tournament: Staged, match: BracketMatch): { name: string; players: Seat[] }[] {
  const onBoards = allRounds(tournament)
    .flatMap(({ matches }) => matches)
    .filter(({ schedule }) => schedule !== null && schedule.state !== "held");
  const playing = [match, ...onBoards].flatMap(({ top, bottom }) => [top, bottom]);
  const marking = [match, ...onBoards].map(({ marker }) => (marker?.kind === "player" ? marker.seat : null));
  const isOwn = ({ matches }: Group) => matches.some(({ index }) => index === match.index);
  return tournament
    .groupStage!.groups.toSorted((a, b) => Number(isOwn(b)) - Number(isOwn(a)))
    .map(({ name, table }) => ({ name, players: table.filter((row) => !playing.includes(row.name) && !marking.includes(row.seat)).map(toSeat) }))
    .filter(({ players }) => players.length > 0);
}
