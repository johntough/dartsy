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
  /** It won't be played on its date, and has no other yet (D49). */
  isPostponed?: true | undefined;
  /** A neutral venue's name (D51): none for the home team's. */
  venue?: string | undefined;
}

/** The most free weeks in a division: one a week for 15 teams meeting 4 times, and 20 breaks. */
export const MAX_FREE_WEEKS = 80;

/** A date with no match (D47): a break for the whole division, such as Christmas, or one team's week off. */
export type FreeWeek = { freeWeekId: string; date: string } & (
  | { kind: 'break'; title: string; description: string }
  | { kind: 'team'; teamId: string }
);

/** What's wrong with a division's free weeks, or undefined if they can be saved. */
export function freeWeekError(freeWeeks: readonly FreeWeek[], teamIds: readonly string[]): string | undefined {
  if (freeWeeks.length > MAX_FREE_WEEKS) return `More than ${MAX_FREE_WEEKS} free weeks`;
  if (new Set(freeWeeks.map((week) => week.freeWeekId)).size < freeWeeks.length) return 'Two free weeks have the same ID';
  const stranger = freeWeeks.find((week) => week.kind === 'team' && !teamIds.includes(week.teamId));
  return stranger && `Free week ${stranger.freeWeekId} is for a team not in the division`;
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

/** The first match postponed by a change that has been played already: one that has can't be (D49). */
export function playedPostponement(before: readonly Fixture[], after: readonly Fixture[], played: readonly string[]): string | undefined {
  const already = before.filter((fixture) => fixture.isPostponed).map((fixture) => fixture.fixtureId);
  return after.find(({ fixtureId, isPostponed }) => isPostponed && played.includes(fixtureId) && !already.includes(fixtureId))?.fixtureId;
}

/** Whether two lists have the same fixtures, in any order, with only when and where they're played different: all a live season allows. */
export function onlyDatesDiffer(before: readonly Fixture[], after: readonly Fixture[]): boolean {
  const pairings = (fixtures: readonly Fixture[]) =>
    fixtures.map(({ fixtureId, homeId, awayId }) => JSON.stringify([fixtureId, homeId, awayId])).sort().join();
  return pairings(before) === pairings(after);
}

/** Soonest first, keeping the order given within a date. */
export function byDate<T extends { date: string }>(dated: readonly T[]): T[] {
  return dated.toSorted((a, b) => a.date.localeCompare(b.date));
}
