import { notFound } from '@dartsy/shared/http';
import type { BoardRepository } from './board-service';
import type { StoredTournament } from './tournament-bracket';
import { type PublicChampion, PublicChampionSchema, type PublicMatchDetail, PublicMatchDetailSchema } from './tournament-public';
import { type TournamentRepository, loadPublicTournament, loadTournament, parseIndex } from './tournament';
import { type ChampionView, championRun, toChampionView } from './tournament-champion';
import { type MatchDetail, toMatchDetail } from './tournament-match-detail';
import { groupRun, knockoutOf, matchesOf } from './tournament-matches';

/** The stats of matches scored on boards (spec: tournament-board-scoring, D6, D33). Anyone signed in may read them, and anyone at all if the tournament is public. */
export class TournamentStatsService {
  constructor(
    private readonly tournaments: Pick<TournamentRepository, 'find'>,
    private readonly boards: Pick<BoardRepository, 'findMatch'>,
  ) {}

  /** One match's, or a 404 if it has none: not finished, or its result was entered by hand. */
  async match(tournamentId: string, matchIndex: string): Promise<MatchDetail> {
    return this.matchOf(await loadTournament(this.tournaments, tournamentId), matchIndex);
  }

  /** The same for someone who isn't signed in (spec: group-tournaments, D31). */
  async publicMatch(tournamentId: string, matchIndex: string): Promise<PublicMatchDetail> {
    return PublicMatchDetailSchema.parse(await this.matchOf(await loadPublicTournament(this.tournaments, tournamentId), matchIndex));
  }

  private async matchOf(tournament: StoredTournament, matchIndex: string): Promise<MatchDetail> {
    const { tournamentId } = tournament;
    const index = parseIndex(matchIndex, tournament.results.length, 'match');
    const scored = tournament.scoring?.scored.includes(index) ? await this.boards.findMatch(tournamentId, index) : undefined;
    // Corrected since the tournament was read, its stats are gone.
    if (scored?.status !== 'complete') throw notFound(`Match ${index} of tournament ${tournamentId} has no stats`);
    const { top, bottom } = matchesOf(tournament)[index]!;
    return toMatchDetail(scored, { top: top!, bottom: bottom! });
  }

  /** The winner's whole tournament, or a 404 until there is a winner. */
  async champion(tournamentId: string): Promise<ChampionView> {
    return this.championOf(await loadTournament(this.tournaments, tournamentId));
  }

  /** The same for someone who isn't signed in (spec: group-tournaments, D31). */
  async publicChampion(tournamentId: string): Promise<PublicChampion> {
    return PublicChampionSchema.parse(await this.championOf(await loadPublicTournament(this.tournaments, tournamentId)));
  }

  private async championOf(tournament: StoredTournament): Promise<ChampionView> {
    const { tournamentId } = tournament;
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
