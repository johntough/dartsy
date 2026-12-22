import { notFound } from '@dartsy/shared/http';
import { type MatchState, legsPlayed } from '@dartsy/shared/match-state';
import type { CurrentLeg } from './board-live';
import { type BoardMatchInfo, legsOf, matchInfo } from './board-match';
import type { BoardRepository } from './board-service';
import { type TournamentRepository, loadTournament, parseIndex } from './tournament';
import { bracketMatches } from './tournament-bracket';

/**
 * GET /tournaments/{tournamentId}/matches/{matchIndex}/live (spec: tournament-live-viewing, D8): a match of a
 * live-viewing tournament as its viewers start from, before its events. `pending`: not on a board yet (or held), and
 * `match` is null until both players are known. `waiting`: on a board, not started. `live`: the match as of its last
 * leg, and the leg under way, if a visit has been sent. `complete`: `matchState` is null if the result was entered by
 * hand.
 */
export type LiveMatchView =
  | { state: 'pending'; board: null; match: BoardMatchInfo | null }
  | { state: 'waiting'; board: number; match: BoardMatchInfo }
  | {
      state: 'live';
      board: number;
      match: BoardMatchInfo;
      attempt: number;
      legsPlayed: number;
      seq: number;
      matchState: MatchState;
      currentLeg: Omit<CurrentLeg, 'seq'> | null;
    }
  | { state: 'complete'; board: null; match: BoardMatchInfo; matchState: MatchState | null };

/** The match, its board and the tournament are read a moment apart: read again if they don't agree, this often. */
export const LIVE_READS = 3;

export class LiveMatchService {
  constructor(
    private readonly tournaments: Pick<TournamentRepository, 'find' | 'boards'>,
    private readonly boards: Pick<BoardRepository, 'findMatch'>,
  ) {}

  /** Anyone signed in may read it, as they may the bracket. A 404 unless the tournament has live viewing. */
  async view(tournamentId: string, matchIndex: string): Promise<LiveMatchView> {
    for (let read = 1; ; read++) {
      const view = await this.read(tournamentId, matchIndex);
      if (view !== undefined) return view;
      // A 500, so the viewer asks again.
      if (read === LIVE_READS) throw new Error(`Match ${matchIndex} of tournament ${tournamentId} kept changing as it was read`);
    }
  }

  /** Undefined if the tournament and the match disagree: one changed between the reads. */
  private async read(tournamentId: string, matchIndex: string): Promise<LiveMatchView | undefined> {
    const tournament = await loadTournament(this.tournaments, tournamentId);
    const { scoring } = tournament;
    if (scoring?.liveViewing !== true) throw notFound(`Tournament ${tournamentId} has no live viewing`);
    const index = parseIndex(matchIndex, tournament.results.length, 'match');
    const { state, top, bottom } = bracketMatches(tournament.lines, tournament.results)[index]!;
    const isKnown = top !== null && bottom !== null;

    if (state === 'played') {
      const stored = scoring.scored.includes(index) ? await this.boards.findMatch(tournamentId, index) : undefined;
      // Corrected since the tournament was read, its stats are gone.
      const matchState = stored?.status === 'complete' ? stored.match : null;
      return { state: 'complete', board: null, match: matchInfo(tournament, index), matchState };
    }
    const entry = scoring.schedule[index];
    if (entry === undefined || !isKnown) return { state: 'pending', board: null, match: isKnown ? matchInfo(tournament, index) : null };
    if (entry.state === 'waiting') return { state: 'waiting', board: entry.board, match: matchInfo(tournament, index) };

    const [stored, boards] = await Promise.all([this.boards.findMatch(tournamentId, index), this.tournaments.boards(tournamentId)]);
    if (stored?.attempt !== entry.attempt || stored.status !== 'live') return undefined;
    const live = boards.find(({ board }) => board === entry.board)?.live;
    const legs = legsOf(stored);
    // A leg from this attempt, and from the same point of it as the match: they're stored apart.
    const current =
      live?.matchIndex === index &&
      live.attempt === entry.attempt &&
      live.legs.top === legs.top &&
      live.legs.bottom === legs.bottom
        ? live.currentLeg
        : undefined;
    return {
      state: 'live',
      board: entry.board,
      match: matchInfo(tournament, index),
      attempt: entry.attempt,
      legsPlayed: legsPlayed(stored.match),
      seq: current?.seq ?? 0,
      matchState: stored.match,
      currentLeg: current === undefined ? null : { starter: current.starter, visits: current.visits },
    };
  }
}
