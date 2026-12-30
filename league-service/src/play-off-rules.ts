import type { Decider } from '@dartsy/shared/standings';
import type { Score } from './result-rules';

/*
 * Play-offs (spec: leagues, D48): extra matches once a season has finished, between any two of its teams. A team's ID is
 * only unique in its division, so a play-off's teams have both: "2/t3".
 */

/** The most in a season. */
export const MAX_PLAY_OFFS = 20;

interface PlayOff {
  playOffId: string;
  date: string;
  homeId: string;
  awayId: string;
  /** Null until it's played. */
  result: { score: Score } | null;
}

export const sideId = (division: number, teamId: string) => `${division}/${teamId}`;

export function splitSide(side: string): { division: number; teamId: string } {
  const [division, teamId] = side.split('/') as [string, string];
  return { division: Number(division), teamId };
}

const divisionsOf = ({ homeId, awayId }: PlayOff) => [splitSide(homeId).division, splitSide(awayId).division];

/** Those with a team from a division, soonest first. */
export function involving<T extends PlayOff>(playOffs: readonly T[], division: number): T[] {
  return playOffs
    .filter((playOff) => divisionsOf(playOff).includes(division))
    .toSorted((a, b) => a.date.localeCompare(b.date) || a.playOffId.localeCompare(b.playOffId));
}

/** Who beat whom in the play-offs between two teams of a division, in the order given: what can change its table. */
export function decidersOf(playOffs: readonly PlayOff[], division: number): Decider[] {
  return playOffs.flatMap((playOff) => {
    const { homeId, awayId, result } = playOff;
    if (result === null || divisionsOf(playOff).some((other) => other !== division)) return [];
    const [home, away] = [splitSide(homeId).teamId, splitSide(awayId).teamId];
    // Never level: a play-off's best of is odd.
    // Stryker disable next-line EqualityOperator: as above.
    return result.score.home > result.score.away ? [{ winnerId: home, loserId: away }] : [{ winnerId: away, loserId: home }];
  });
}
