/*
 * A team removed part way through a season, as when it folds (spec: leagues, D50). It stays in the division, marked, as
 * its matches are still there: they're void, but for those already played if its results are kept. Nothing is deleted, so
 * a team can be put back.
 */

/** What becomes of its results: `void`, so that they count for nobody, or `keep`. */
export type Removal = 'void' | 'keep';

interface MaybeRemoved {
  teamId: string;
  removal?: Removal | undefined;
}

/** Whether a match counts for nothing, as one of its teams was removed. One that hasn't been played always is. */
export function isVoid({ homeId, awayId }: { homeId: string; awayId: string }, teams: readonly MaybeRemoved[], isPlayed: boolean): boolean {
  const sides = teams.filter(({ teamId }) => teamId === homeId || teamId === awayId);
  return sides.some(({ removal }) => removal === 'void' || (removal === 'keep' && !isPlayed));
}

/** The teams in the table: not one whose results are void, as it'd have none. */
export function ranked<T extends MaybeRemoved>(teams: readonly T[]): T[] {
  return teams.filter(({ removal }) => removal !== 'void');
}
