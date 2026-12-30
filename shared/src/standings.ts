import { type Place, groupBy, placeGroups } from './ranking';

/*
 * A table worked out from its results each time it's read, so a corrected result can't leave a wrong total behind: a
 * league division's (spec: leagues, D24-D26), and a tournament group's (spec: group-tournaments, D10, D11), whose teams are
 * its players.
 */

/** What the table needs of a team: more is allowed, and ignored. */
interface Team {
  teamId: string;
  name: string;
}

/** A match that has been played. */
export interface PlayedMatch {
  homeId: string;
  awayId: string;
  score: { home: number; away: number };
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

/** A play-off that's been won. */
export interface Decider {
  winnerId: string;
  loserId: string;
}

/**
 * Every team, best first: one that hasn't played has zeros. `deciders`, in the order they were played, only change the
 * order of teams level on points (D48).
 */
export function standings(
  teams: readonly Team[],
  matches: readonly PlayedMatch[],
  points: Points,
  // Stryker disable next-line ArrayDeclaration: anything else in it would name no team, so it'd be ignored.
  deciders: readonly Decider[] = [],
): StandingsRow[] {
  const records = new Map(teams.map(({ teamId }) => [teamId, recordOf(teamId, matches, points)]));
  // Either may have been removed from the season since (D50).
  const isLevel = ({ winnerId, loserId }: Decider) =>
    records.has(winnerId) && records.get(winnerId)!.points === records.get(loserId)?.points;
  const groups = deciders.filter(isLevel).reduce(promote, separate(teams, matches, points));
  return placeGroups(groups.map((group) => group.map(({ teamId }) => records.get(teamId)!)));
}

/** Moves a play-off's winner to just above its loser, in a position of its own, unless it's above already. */
function promote(groups: Team[][], { winnerId, loserId }: Decider): Team[][] {
  const placeOf = (teamId: string, among: Team[][]) => among.findIndex((group) => group.some((team) => team.teamId === teamId));
  const place = placeOf(winnerId, groups);
  if (place < placeOf(loserId, groups)) return groups;
  const winner = groups[place]!.filter((team) => team.teamId === winnerId);
  const others = groups.map((group) => group.filter((team) => team.teamId !== winnerId));
  return others.toSpliced(placeOf(loserId, others), 0, winner);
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
