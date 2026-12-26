/*
 * Which fixtures can be saved (spec: leagues, D12, D20). Only errors are checked here: the warnings, such as a team
 * playing twice on one date, are the editor's.
 */

/** The most fixtures in a division: 15 teams meeting 4 times. */
export const MAX_FIXTURES = 420;

export interface Fixture {
  /** Made by the browser, unique in the division: a result is kept under it. */
  fixtureId: string;
  /** A calendar date, "2027-01-04": the same day wherever it's read. */
  date: string;
  homeId: string;
  awayId: string;
}

/** What's wrong with a division's fixtures, or undefined if they can be saved. */
export function fixtureError(fixtures: readonly Fixture[], teamIds: readonly string[]): string | undefined {
  if (fixtures.length > MAX_FIXTURES) return `More than ${MAX_FIXTURES} fixtures`;
  if (new Set(fixtures.map((fixture) => fixture.fixtureId)).size < fixtures.length) return 'Two fixtures have the same ID';
  for (const { fixtureId, homeId, awayId } of fixtures) {
    if (homeId === awayId) return `Fixture ${fixtureId} has a team against itself`;
    if (!teamIds.includes(homeId) || !teamIds.includes(awayId)) return `Fixture ${fixtureId} has a team not in the division`;
  }
  return undefined;
}

/** Whether two lists have the same fixtures, in any order, with only their dates different: all a live season allows. */
export function onlyDatesDiffer(before: readonly Fixture[], after: readonly Fixture[]): boolean {
  const pairings = (fixtures: readonly Fixture[]) =>
    fixtures.map(({ fixtureId, homeId, awayId }) => JSON.stringify([fixtureId, homeId, awayId])).sort().join();
  return pairings(before) === pairings(after);
}

/** Soonest first, keeping the order given within a date. */
export function byDate(fixtures: readonly Fixture[]): Fixture[] {
  return fixtures.toSorted((a, b) => a.date.localeCompare(b.date));
}
