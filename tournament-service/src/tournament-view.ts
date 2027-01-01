import { type GroupSettings, planFor } from './group-setup';
import { nextOnBoard } from './group-schedule';
import { type MarkerView, markerView } from './markers';
import { type GroupRow, type Seat, averageSeats, groupTable, levelSeats } from './group-table';
import { type ManageView, manageView } from './tournament-administrators';
import { type RegistrationView, isUndrawn, registrationView } from './tournament-registrations';
import {
  type BoardStatus,
  type BracketMatch,
  type Format,
  type Scoring,
  type StoredTournament,
  type TournamentStatus,
  bestOfForRound,
  boardNumbers,
  roundCount,
  roundName,
  roundStart,
} from './tournament-bracket';
import { type GroupTournament, groupsOf, hasGroups, knockoutOf, outcomeOf } from './tournament-matches';

/** A tournament as it's sent to someone signed in, with its tables and bracket worked out. Pure. */

/** What a scored tournament's match says besides its place in the bracket (tournament-board-scoring, D8). */
export interface MatchScoring {
  /** On a board, with the legs so far once it's live and they're known; or held; or null: neither. */
  schedule:
    | { state: 'waiting'; board: number }
    | { state: 'live'; board: number; legs?: { top: number; bottom: number } }
    | { state: 'held' }
    | null;
  /** The organiser replaced the result a board gave it. */
  corrected: boolean;
  /** It was scored on a board, so its stats can be opened. */
  hasStats: boolean;
}

export interface BracketRound {
  name: string;
  bestOf: number;
  /**
   * With a MatchScoring each if the tournament is scored on boards; a draw-only one has none of those fields. And a
   * marker, or null if nobody has it yet, if it has groups (spec: group-tournaments, D46).
   */
  matches: (BracketMatch & Partial<MatchScoring> & { marker?: MarkerView | null })[];
}

/** A group, with its table as it stands. */
export interface GroupView {
  name: string;
  table: GroupRow[];
  /** Who has been removed since the draw: they aren't in the table, and their matches are void (D15). */
  removed: Seat[];
  /** In the order they're played. */
  matches: BracketRound['matches'];
  /** Seats still level for a place that goes through, once every match is played: nearest the bull is needed (D35). */
  level: number[][];
  /** Seats that were level after head to head, and that averages separated, best first, once every match is played (D12). */
  byAverage: number[][];
  /** Those separated by nearest the bull, best first, so that it can be changed (D37). */
  bulls: number[][];
  /** The matches that have been played, by number, in the order they finished (spec: group-tournaments, D47). */
  finished: number[];
  /** The match its board plays after the one it has (D28), by number. Null if there's none, or none that can be yet. */
  next: number | null;
}

/** GET /tournaments/{tournamentId}: the tournament with its bracket worked out (D11), as the caller sees it. */
export interface TournamentView {
  tournamentId: string;
  name: string;
  venueKey: string;
  venueName: string;
  creatorName: string;
  /** Whether the caller made it, and so may delete it. The creator's subject is never returned (D10). */
  isCreator: boolean;
  /** Who runs it, for someone who does and so may change it (spec: group-tournaments, D51). Null for anyone else. */
  manage: ManageView | null;
  createdAt: string;
  startsAt: string;
  format: Format;
  /** Before the draw: everyone with a place, confirmed or not (spec: tournament-registration, D9). */
  playerCount: number;
  status: TournamentStatus;
  champion: string | null;
  version: number;
  /** The players confirmed before the draw, in the order they were. Empty once it's made: they're in the rounds (D29). */
  players: string[];
  /** Who has registered, and who can (spec: tournament-registration). Null once it's drawn. */
  registration: RegistrationView | null;
  /** Empty before the draw, and until its groups are decided if it has them. */
  rounds: BracketRound[];
  /** Only for a tournament with groups (spec: group-tournaments). Before the draw, its groups are those there'd be now. */
  groupStage?: GroupSettings & {
    /** Empty before the draw. */
    groups: GroupView[];
  };
  /** Only for one with groups: whether anyone with the link can view it once it's drawn (spec: group-tournaments, D30). */
  isPublic?: boolean;
  /** Null for a draw-only tournament. */
  scoring: { startingScore: number; boardCount: number; liveViewing: boolean } | null;
  /** For whoever runs it, of a scored tournament: each open board, and any closed one still playing its last match. */
  boards?: Omit<BoardStatus, 'live'>[];
}

/** `boards`: those with an item, for a scored tournament. One never paired has none. */
export function toView(
  tournament: StoredTournament,
  callerSubject: string,
  // Stryker disable next-line ArrayDeclaration: an element that isn't a board is never found, so it's the same as none.
  boards: readonly BoardStatus[] = [],
): TournamentView {
  const { scoring } = tournament;
  const manage = manageView(tournament, callerSubject);
  const bracket = knockoutOf(tournament);
  const size = bracket.length + 1;
  const rounds = bracket.length === 0 ? 0 : roundCount(size);
  const shown = (match: BracketMatch) => ({
    ...match,
    ...(scoring !== undefined && matchScoring(scoring, match, boards)),
    ...(hasGroups(tournament) && { marker: markerView(tournament, match) }),
  });
  const matches = bracket.map(shown);
  return {
    tournamentId: tournament.tournamentId,
    name: tournament.name,
    venueKey: tournament.venueKey,
    venueName: tournament.venueName,
    creatorName: tournament.creatorName,
    isCreator: tournament.creatorSubject === callerSubject,
    manage,
    createdAt: tournament.createdAt,
    startsAt: tournament.startsAt,
    format: tournament.format,
    playerCount: tournament.playerCount,
    ...outcomeOf(tournament),
    version: tournament.version,
    players: tournament.players ?? [],
    registration: registrationView(tournament, callerSubject),
    rounds: Array.from({ length: rounds }, (_, round) => ({
      name: roundName(round, rounds),
      bestOf: bestOfForRound(tournament.format, round, rounds),
      matches: matches.slice(roundStart(round, size), roundStart(round + 1, size)),
    })),
    ...(hasGroups(tournament) && { isPublic: tournament.isPublic === true, groupStage: groupStageView(tournament, shown) }),
    scoring:
      scoring === undefined
        ? null
        : { startingScore: scoring.startingScore, boardCount: scoring.boardCount, liveViewing: scoring.liveViewing === true },
    ...(scoring !== undefined && manage !== null && { boards: boardViews(scoring, boards) }),
  };
}

function groupStageView(tournament: GroupTournament, shown: (match: BracketMatch) => GroupView['matches'][number]): NonNullable<TournamentView['groupStage']> {
  const { groupStage, results } = tournament;
  const { groupCount, advancing } = isUndrawn(tournament) ? planFor(tournament.players.length, groupStage) : groupStage;
  return {
    maxPlayers: groupStage.maxPlayers,
    groupCount,
    advancing,
    bestOf: groupStage.bestOf,
    groups: groupsOf(groupStage, results).map((group, i) => {
      const table = groupTable(group, groupStage);
      const played = group.matches.filter(({ match }) => match.state === 'played').map(({ match }) => match.index);
      return {
        name: group.name,
        table,
        removed: group.removed,
        matches: group.matches.map(({ match }) => shown(match)),
        level: levelSeats(group, table, groupStage.advancing),
        byAverage: averageSeats(group, table, groupStage),
        bulls: groupStage.bulls.filter(([best]) => table.some(({ seat }) => seat === best)),
        finished: groupStage.finished.filter((index) => played.includes(index)),
        next: nextOnBoard(tournament, i + 1) ?? null,
      };
    }),
  };
}

function matchScoring(scoring: Scoring, match: BracketMatch, boards: readonly BoardStatus[]): MatchScoring {
  return {
    schedule: matchSchedule(scoring, match.index, boards),
    // Cleared since: there's no result to mark until there's another.
    corrected: match.result !== null && scoring.corrected.includes(match.index),
    hasStats: scoring.scored.includes(match.index),
  };
}

function matchSchedule(scoring: Scoring, index: number, boards: readonly BoardStatus[]): MatchScoring['schedule'] {
  const entry = scoring.schedule[index];
  if (entry === undefined) return scoring.held.includes(index) ? { state: 'held' } : null;
  if (entry.state === 'waiting') return { state: 'waiting', board: entry.board };
  // The board's item is read apart from the tournament, so it may be a moment behind or ahead: only this start's legs.
  // Attempts are never used twice in a tournament, so one is enough to tell.
  const live = boards.find(({ board }) => board === entry.board)?.live;
  return { state: 'live', board: entry.board, ...(live?.attempt === entry.attempt && { legs: live.legs }) };
}

function boardViews(scoring: Scoring, boards: readonly BoardStatus[]): Omit<BoardStatus, 'live'>[] {
  const closing = Object.values(scoring.schedule)
    .map(({ board }) => board)
    .filter((board) => board > scoring.boardCount)
    .sort((a, b) => a - b);
  return [...boardNumbers(scoring.boardCount), ...closing].map((board) => {
    const { paired, pairedAt, lastSeenAt } = boards.find((item) => item.board === board) ?? UNPAIRED;
    return { board, paired, pairedAt, lastSeenAt };
  });
}

const UNPAIRED = { paired: false, pairedAt: null, lastSeenAt: null };
