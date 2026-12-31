import { badRequest, conflict } from '@dartsy/shared/http';
import { checkSameMatch, clearWonLeg, requirePlausible } from '@dartsy/shared/match-rules';
import { type MatchState, type UserMatchState, legsPlayed, newPlayer } from '@dartsy/shared/match-state';
import type { MatchTotals } from './group-setup';
import type { Side, StoredTournament } from './tournament-bracket';
import { matchesOf, placeOf } from './tournament-matches';

/*
 * A tournament match scored on a board (spec: tournament-board-scoring, D7, D10-D12). It's scored as a Play mode match
 * is, under the same rules (@dartsy/shared/match-rules), but belongs to its tournament: the players are "top" and
 * "bottom", linked to no account. Pure.
 */

/** A match being scored, or scored: its item in dartsy-tournament-scoring. */
export interface BoardMatch {
  matchIndex: number;
  /** Which start of the match this is (see ScheduleEntry). */
  attempt: number;
  board: number;
  status: 'live' | 'complete';
  startedAt: string;
  /** Once it's complete. */
  completedAt?: string;
  match: MatchState;
}

/** What a board shows of its match. */
export interface BoardMatchInfo {
  matchIndex: number;
  top: string;
  bottom: string;
  round: string;
  bestOf: number;
  startingScore: number;
}

/** A match with both its players, in a tournament that's scored on boards. */
export function matchInfo(tournament: StoredTournament, matchIndex: number): BoardMatchInfo {
  const { top, bottom } = matchesOf(tournament)[matchIndex]!;
  return {
    matchIndex,
    top: top!,
    bottom: bottom!,
    ...placeOf(tournament, matchIndex),
    startingScore: tournament.scoring!.startingScore,
  };
}

export interface MatchStart {
  tournamentId: string;
  info: BoardMatchInfo;
  board: number;
  attempt: number;
  firstThrower: Side;
  startedAt: string;
}

export function startMatch({ tournamentId, info, board, attempt, firstThrower, startedAt }: MatchStart): BoardMatch {
  const { matchIndex } = info;
  return {
    matchIndex,
    attempt,
    board,
    status: 'live',
    startedAt,
    match: {
      matchId: `${tournamentId}:${matchIndex}:${attempt}`,
      matchStatus: 'IN_PROGRESS',
      gameMode: 'LOCAL',
      initialStartingScore: info.startingScore,
      totalLegs: info.bestOf,
      currentLegStarterPlayerSubject: firstThrower,
      currentTurnPlayerSubject: firstThrower,
      initiatorUserMatchState: newPlayer('top', info.top, null),
      challengedUserMatchState: newPlayer('bottom', info.bottom, null),
      legs: [],
    },
  };
}

/**
 * A live match with the device's save applied, as MatchService.updateState does for Play mode. The match ID names the
 * attempt, so a save for one that was abandoned is a 409. Every leg played must be recorded: the result is taken from
 * the match, so it has to be one its scores show.
 */
export function applySave(stored: BoardMatch, update: MatchState, now: string): BoardMatch {
  const matchId = stored.match.matchId!;
  if (update.matchId !== matchId) throw conflict(`Match ${matchId} has replaced the one being saved`);
  checkSameMatch(matchId, stored.match, update);
  requirePlausible(matchId, update);
  if (update.legs.length !== legsPlayed(update)) {
    throw badRequest(`Update for match ${matchId} records ${update.legs.length} of ${legsPlayed(update)} legs played`);
  }
  if (legsPlayed(update) < legsPlayed(stored.match)) {
    throw conflict(`Update for match ${matchId} has fewer legs played than the stored match`);
  }
  const match: MatchState = {
    ...update,
    initiatorUserMatchState: named(update.initiatorUserMatchState, stored.match.initiatorUserMatchState),
    challengedUserMatchState: named(update.challengedUserMatchState, stored.match.challengedUserMatchState),
  };
  clearWonLeg(match);
  const complete = match.matchStatus === 'COMPLETED';
  return { ...stored, match, ...(complete && { status: 'complete', completedAt: now }) };
}

/** A device can't rename a player: that's the organiser's. */
function named(player: UserMatchState, { name, location }: UserMatchState): UserMatchState {
  return { ...player, name, location };
}

/** The legs each player has won: a live match's score, and a complete one's result. */
export function legsOf({ match }: BoardMatch): { top: number; bottom: number } {
  return { top: match.initiatorUserMatchState.legsWon, bottom: match.challengedUserMatchState.legsWon };
}

/** What a group's averages need of a match (spec: group-tournaments, D13). */
export function totalsOf({ match }: BoardMatch): MatchTotals {
  const of = (player: UserMatchState): [number, number] => [player.totalMatchScore, player.totalMatchDartsThrown];
  return { top: of(match.initiatorUserMatchState), bottom: of(match.challengedUserMatchState) };
}
