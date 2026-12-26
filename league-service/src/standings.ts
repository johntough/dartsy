import type { Team } from './league';
import { type Place, groupBy, placeGroups } from './ranking';
import type { Score } from './result-rules';

/*
 * A division's table, worked out from its results each time it's read (spec: leagues, D24-D26), so a corrected result
 * can't leave a wrong total behind.
 */

/** A match that has been played. */
export interface PlayedMatch {
  homeId: string;
  awayId: string;
  score: Score;
}

export interface Points {
  win: number;
  /** Null when no match can be drawn. */
  draw: number | null;
}

interface TeamRecord {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gamesFor: number;
  gamesAgainst: number;
  gamesDifference: number;
  points: number;
}

export type StandingsRow = TeamRecord & Place;

/** Every team, best first: one that hasn't played has zeros. */
export function standings(teams: readonly Team[], matches: readonly PlayedMatch[], points: Points): StandingsRow[] {
  const records = new Map(teams.map(({ teamId }) => [teamId, recordOf(teamId, matches, points)]));
  const groups = separate(teams, matches, points);
  return placeGroups(groups.map((group) => group.map(({ teamId }) => records.get(teamId)!)));
}

/**
 * Teams in order, those that can't be separated together, A to Z. Ranked by points then games difference in the matches
 * between them: for the whole division that's every match, and for teams still level it's head to head, repeated for as
 * long as it separates any of them (D26).
 */
function separate(teams: readonly Team[], matches: readonly PlayedMatch[], points: Points): Team[][] {
  const ids = teams.map((team) => team.teamId);
  const between = matches.filter(({ homeId, awayId }) => ids.includes(homeId) && ids.includes(awayId));
  const ranked = teams.map((team) => ({ team, record: recordOf(team.teamId, between, points) }));
  const groups = groupBy(
    ranked,
    (a, b) => b.record.points - a.record.points || b.record.gamesDifference - a.record.gamesDifference,
  ).map((group) => group.map(({ team }) => team));
  if (groups.length === 1) return [teams.toSorted((a, b) => a.name.localeCompare(b.name, 'en'))];
  return groups.flatMap((group) => separate(group, between, points));
}

function recordOf(teamId: string, matches: readonly PlayedMatch[], { win, draw }: Points): TeamRecord {
  const scores = matches.flatMap(({ homeId, awayId, score: { home, away } }) => {
    if (homeId === teamId) return [{ own: home, other: away }];
    return awayId === teamId ? [{ own: away, other: home }] : [];
  });
  const won = scores.filter(({ own, other }) => own > other).length;
  const drawn = scores.filter(({ own, other }) => own === other).length;
  const gamesFor = scores.reduce((sum, { own }) => sum + own, 0);
  const gamesAgainst = scores.reduce((sum, { other }) => sum + other, 0);
  return {
    teamId,
    played: scores.length,
    won,
    drawn,
    lost: scores.length - won - drawn,
    gamesFor,
    gamesAgainst,
    gamesDifference: gamesFor - gamesAgainst,
    points: won * win + drawn * (draw ?? 0),
  };
}
