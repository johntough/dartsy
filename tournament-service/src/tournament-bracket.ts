/*
 * A knockout bracket worked out from its draw and its results (spec: tournaments, D6, D11-D14, D29). Pure: the service
 * stores only the lines (who was drawn where) and each match's result, and everything else - who plays in each later
 * match, who won, which round is which - is derived here, so a corrected result can never leave a stale name behind.
 *
 * Matches are numbered round by round, top to bottom. Round 0 has matches 0 to P/2 - 1, match m taking lines 2m and
 * 2m + 1; the final is match P - 2. The winner of match m goes to match m/2 (rounded down) of the next round: its top
 * slot if m is even, its bottom slot if odd.
 */

/** Best of: the same for every match, or one for each of the last three rounds and one for the rest. */
export type Format =
  | { kind: 'fixed'; bestOf: number }
  | { kind: 'byRound'; earlierRounds: number; quarterFinal: number; semiFinal: number; final: number };

export type Side = 'top' | 'bottom';

/** Legs each player won, or a walkover naming the player who goes through. */
export type Result = { top: number; bottom: number } | { walkover: Side };

/**
 * - upcoming: the draw hasn't been made (spec: tournament-board-scoring, D28).
 * - inProgress: it's drawn, and the final has no result.
 * - complete: the final has a result.
 */
export type TournamentStatus = 'upcoming' | 'inProgress' | 'complete';

/** A tournament as stored in dartsy-tournaments (D7). */
export interface StoredTournament {
  tournamentId: string;
  creatorSubject: string;
  creatorName: string;
  name: string;
  venueKey: string;
  venueName: string;
  createdAt: string;
  /** When it's due to start: a UTC instant, always as Date.toISOString writes it, so it sorts as text (D27). */
  startsAt: string;
  format: Format;
  /** The players in the order entered, until the draw is made; then they're in `lines`, and this is gone (D28). */
  players?: string[];
  /** Every line of the bracket, top to bottom: a player's name, or null for a bye. Empty until the draw is made. */
  lines: (string | null)[];
  /** Each match's result, by match number. Always null for a bye. */
  results: (Result | null)[];
  playerCount: number;
  status: TournamentStatus;
  /** The final's winner, once there is one. Stored (not only derived) so the list can show it. */
  champion?: string;
  /** Raised by one on every change, so a change made from a stale copy is refused (D12). */
  version: number;
}

/**
 * - bye: a first-round match with only one player, who goes through.
 * - waiting: a player isn't known yet.
 * - ready: both players are known and there's no result.
 * - played: there's a result.
 */
export type MatchState = 'bye' | 'waiting' | 'ready' | 'played';

export interface BracketMatch {
  index: number;
  /** The player, or null: a bye in a `bye` match, not yet known in a `waiting` one. */
  top: string | null;
  bottom: string | null;
  result: Result | null;
  /** Who goes through: from the result, or the only player in a bye. */
  winner: Side | null;
  state: MatchState;
}

/** The number of rounds in a bracket of `size` lines: 2 for 4 lines, 9 for 512. */
export function roundCount(size: number): number {
  let rounds = 1;
  while (2 ** rounds < size) rounds++;
  return rounds;
}

/** The number of the first match in `round` (0 for the first round). */
export function roundStart(round: number, size: number): number {
  return size - size / 2 ** round;
}

/** The round a match is in, and its place in that round from the top. */
export function locate(index: number, size: number): { round: number; position: number } {
  let round = 0;
  while (roundStart(round + 1, size) <= index) round++;
  return { round, position: index - roundStart(round, size) };
}

/** The match a match's winner goes on to, or null for the final. */
export function nextMatch(index: number, size: number): number | null {
  if (index === size - 2) return null;
  const { round, position } = locate(index, size);
  return roundStart(round + 1, size) + Math.floor(position / 2);
}

/** Final, Semi-finals, Quarter-finals, then Last 16, Last 32 and so on, counting back from the final. */
export function roundName(round: number, rounds: number): string {
  const fromEnd = rounds - 1 - round;
  if (fromEnd === 0) return 'Final';
  if (fromEnd === 1) return 'Semi-finals';
  if (fromEnd === 2) return 'Quarter-finals';
  return `Last ${2 ** (fromEnd + 1)}`;
}

/** Best of for a round: the last three rounds have their own in a by-round format, the rest share earlierRounds. */
export function bestOfForRound(format: Format, round: number, rounds: number): number {
  if (format.kind === 'fixed') return format.bestOf;
  const fromEnd = rounds - 1 - round;
  if (fromEnd === 0) return format.final;
  if (fromEnd === 1) return format.semiFinal;
  if (fromEnd === 2) return format.quarterFinal;
  return format.earlierRounds;
}

/** The legs it takes to win a best of: 4 for a best of 7. */
export function legsToWin(bestOf: number): number {
  return (bestOf + 1) / 2;
}

/** A result is possible in a best of: a walkover, or one player on exactly the legs to win and the other below them. */
export function isValidResult(result: Result, bestOf: number): boolean {
  if ('walkover' in result) return true;
  const needed = legsToWin(bestOf);
  return Math.max(result.top, result.bottom) === needed && Math.min(result.top, result.bottom) < needed;
}

export function winnerSide(result: Result): Side {
  if ('walkover' in result) return result.walkover;
  // Stryker disable next-line EqualityOperator: a valid result never has equal legs (isValidResult), so >= is the same.
  return result.top > result.bottom ? 'top' : 'bottom';
}

function winnerName(match: BracketMatch): string | null {
  return match.winner === null ? null : match[match.winner];
}

/**
 * Every match of the bracket, by number: who's in it, its result, who goes through, and its state. None before the draw.
 */
export function bracketMatches(lines: readonly (string | null)[], results: readonly (Result | null)[]): BracketMatch[] {
  const size = lines.length;
  const matches: BracketMatch[] = [];
  for (let index = 0; index < size / 2; index++) {
    const top = lines[2 * index]!;
    const bottom = lines[2 * index + 1]!;
    if (top === null || bottom === null) {
      matches.push({ index, top, bottom, result: null, winner: top === null ? 'bottom' : 'top', state: 'bye' });
    } else {
      matches.push(played(index, top, bottom, results[index]!));
    }
  }
  // Every later match's feeders come before it, so their winners are known by the time it's reached.
  for (let index = size / 2; index < size - 1; index++) {
    const { round, position } = locate(index, size);
    const feeder = roundStart(round - 1, size) + 2 * position;
    matches.push(played(index, winnerName(matches[feeder]!), winnerName(matches[feeder + 1]!), results[index]!));
  }
  return matches;
}

function played(index: number, top: string | null, bottom: string | null, result: Result | null): BracketMatch {
  if (result !== null) return { index, top, bottom, result, winner: winnerSide(result), state: 'played' };
  return { index, top, bottom, result: null, winner: null, state: top !== null && bottom !== null ? 'ready' : 'waiting' };
}

/**
 * Whether a match's result may be entered, changed or cleared (D13): it must have both players, and the match its
 * winner went into mustn't have a result yet, so a change can't pull a player out of a match they've played.
 */
export function canChangeResult(matches: readonly BracketMatch[], index: number): boolean {
  const match = matches[index]!;
  if (match.state !== 'ready' && match.state !== 'played') return false;
  const next = nextMatch(index, matches.length + 1);
  return next === null || matches[next]!.result === null;
}

/** upcoming until there's a draw; complete once the final has a result, with its winner as champion. */
export function outcome(matches: readonly BracketMatch[]): { status: TournamentStatus; champion: string | null } {
  if (matches.length === 0) return { status: 'upcoming', champion: null };
  const champion = winnerName(matches[matches.length - 1]!);
  return { status: champion === null ? 'inProgress' : 'complete', champion };
}

export interface BracketRound {
  name: string;
  bestOf: number;
  matches: BracketMatch[];
}

/** GET /tournaments/{tournamentId}: the tournament with its bracket worked out (D11), as the caller sees it. */
export interface TournamentView {
  tournamentId: string;
  name: string;
  venueKey: string;
  venueName: string;
  creatorName: string;
  /** Whether the caller made it, and so may change it. The creator's subject is never returned (D10). */
  isCreator: boolean;
  createdAt: string;
  startsAt: string;
  format: Format;
  playerCount: number;
  status: TournamentStatus;
  champion: string | null;
  version: number;
  /** The players before the draw, in the order entered. Empty once it's made: they're in the rounds (D29). */
  players: string[];
  /** Empty before the draw. */
  rounds: BracketRound[];
}

export function toView(tournament: StoredTournament, callerSubject: string): TournamentView {
  const size = tournament.lines.length;
  const rounds = size === 0 ? 0 : roundCount(size);
  const matches = bracketMatches(tournament.lines, tournament.results);
  return {
    tournamentId: tournament.tournamentId,
    name: tournament.name,
    venueKey: tournament.venueKey,
    venueName: tournament.venueName,
    creatorName: tournament.creatorName,
    isCreator: tournament.creatorSubject === callerSubject,
    createdAt: tournament.createdAt,
    startsAt: tournament.startsAt,
    format: tournament.format,
    playerCount: tournament.playerCount,
    ...outcome(matches),
    version: tournament.version,
    players: tournament.players ?? [],
    rounds: Array.from({ length: rounds }, (_, round) => ({
      name: roundName(round, rounds),
      bestOf: bestOfForRound(tournament.format, round, rounds),
      matches: matches.slice(roundStart(round, size), roundStart(round + 1, size)),
    })),
  };
}
