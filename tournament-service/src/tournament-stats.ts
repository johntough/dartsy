import { notFound } from '@dartsy/shared/http';
import type { BoardRepository } from './board-service';
import { type TournamentRepository, loadTournament, parseIndex } from './tournament';
import { type ChampionView, championRun, toChampionView } from './tournament-champion';
import { type MatchDetail, toMatchDetail } from './tournament-match-detail';
import { groupRun, knockoutOf, matchesOf } from './tournament-matches';

/** The stats of matches scored on boards (spec: tournament-board-scoring, D6, D33). Anyone signed in may read them. */
export class TournamentStatsService {
  constructor(
    private readonly tournaments: Pick<TournamentRepository, 'find'>,
    private readonly boards: Pick<BoardRepository, 'findMatch'>,
  ) {}

  /** One match's, or a 404 if it has none: not finished, or its result was entered by hand. */
  async match(tournamentId: string, matchIndex: string): Promise<MatchDetail> {
    const tournament = await loadTournament(this.tournaments, tournamentId);
    const index = parseIndex(matchIndex, tournament.results.length, 'match');
    const scored = tournament.scoring?.scored.includes(index) ? await this.boards.findMatch(tournamentId, index) : undefined;
    // Corrected since the tournament was read, its stats are gone.
    if (scored?.status !== 'complete') throw notFound(`Match ${index} of tournament ${tournamentId} has no stats`);
    const { top, bottom } = matchesOf(tournament)[index]!;
    return toMatchDetail(scored, { top: top!, bottom: bottom! });
  }

  /** The winner's whole tournament, or a 404 until there is a winner. */
  async champion(tournamentId: string): Promise<ChampionView> {
    const tournament = await loadTournament(this.tournaments, tournamentId);
    if (tournament.status !== 'complete') throw notFound(`Tournament ${tournamentId} has no winner yet`);
    const matches = knockoutOf(tournament);
    const run = championRun(matches);
    const inGroup = groupRun(tournament, run[0]!);
    // At most 11: 7 in a group of 8, and 4 rounds. Or 9, the rounds of 512 players.
    const found = await Promise.all(
      [...inGroup, ...run]
        .filter(({ match }) => tournament.scoring?.scored.includes(match.index))
        .map(({ match }) => this.boards.findMatch(tournamentId, match.index)),
    );
    const scored = found.filter((match) => match?.status === 'complete') as NonNullable<(typeof found)[number]>[];
    return toChampionView(matches, scored, inGroup);
  }
}
