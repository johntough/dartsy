import type { Fixture, FreeWeek, Schedule, Team } from "@/lib/league";

/*
 * Editing a division's fixtures (spec: leagues, D18-D20). Dates are calendar dates ("2027-01-04"), added to and compared
 * in UTC, so a clock change never moves one. Nothing here changes the list it's given.
 */

/** The most fixtures in a division: 15 teams meeting 4 times. */
export const MAX_FIXTURES = 420;

/** The most free weeks in one, as league-service allows. */
export const MAX_FREE_WEEKS = 80;

/** How far from the season's start a fixture can be: further is a slip in typing the year. */
const MAX_DAYS_FROM_START = 731;

const DAY_MS = 24 * 60 * 60 * 1000;

const DATE = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "Mon 4 Jan 2027". */
export function formatDate(date: string): string {
  return DATE.format(new Date(date)).replaceAll(",", "");
}

export function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / DAY_MS;
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Why a fixture can't be on a date, or null if it can. */
export function dateProblem(date: string, startDate: string): string | null {
  // Not a date until all of it is typed; and a year of more than four digits isn't one that can be sent.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Choose a date";
  return Math.abs(daysBetween(startDate, date)) > MAX_DAYS_FROM_START ? "Choose a date within two years of the season's start" : null;
}

const randomBytes = () => crypto.getRandomValues(new Uint8Array(6));

/** An ID for a new fixture: 8 characters, as league-service keeps up to 420 in one item. */
export function newFixtureId(fixtures: readonly Fixture[], random: () => Uint8Array = randomBytes): string {
  return newId(fixtures.map(({ fixtureId }) => fixtureId), random);
}

/** One for a new free week. */
export function newFreeWeekId(freeWeeks: readonly FreeWeek[], random: () => Uint8Array = randomBytes): string {
  return newId(freeWeeks.map(({ freeWeekId }) => freeWeekId), random);
}

function newId(taken: readonly string[], random: () => Uint8Array): string {
  for (;;) {
    const id = btoa(String.fromCharCode(...random())).replaceAll("+", "-").replaceAll("/", "_");
    if (!taken.includes(id)) return id;
  }
}

export interface MatchDay {
  date: string;
  fixtures: Fixture[];
  freeWeeks: FreeWeek[];
}

/** The fixtures and free weeks by date, soonest first, and within a date in the order they were added. */
export function matchDays({ fixtures, freeWeeks }: Schedule): MatchDay[] {
  const dates = new Set([...fixtures, ...freeWeeks].map(({ date }) => date));
  return [...dates].sort().map((date) => ({
    date,
    fixtures: fixtures.filter((fixture) => fixture.date === date),
    freeWeeks: freeWeeks.filter((week) => week.date === date),
  }));
}

const timesPlaying = (teamId: string, fixtures: readonly Fixture[]) =>
  fixtures.filter(({ homeId, awayId }) => homeId === teamId || awayId === teamId).length;

/** The teams still in the season (D50). */
export const activeTeams = (teams: readonly Team[]) => teams.filter(({ removal }) => removal === undefined);

/** The fixtures between them: those that are still to be played, or have been. */
export function activeFixtures(fixtures: readonly Fixture[], teams: readonly Team[]): Fixture[] {
  const removed = teams.filter(({ removal }) => removal !== undefined).map(({ teamId }) => teamId);
  return fixtures.filter(({ homeId, awayId }) => !removed.includes(homeId) && !removed.includes(awayId));
}

/** What to check about a match day, though it can be saved (D20). A postponed match isn't played on it. */
export function warnings({ date, fixtures: all, freeWeeks }: MatchDay, teams: readonly Team[], startDate: string): string[] {
  const fixtures = all.filter((fixture) => !fixture.isPostponed);
  const busy = teams.flatMap((team) => {
    const times = timesPlaying(team.teamId, fixtures);
    return times > 1 ? [`${team.name} plays ${times === 2 ? "twice" : `${times} times`} on this date`] : [];
  });
  // Stryker disable next-line ConditionalExpression: a break has no team to match, so the kind is only checked for its type.
  const isFree = (team: Team) => freeWeeks.some((week) => week.kind === "team" && week.teamId === team.teamId);
  const notFree = teams
    .filter((team) => timesPlaying(team.teamId, fixtures) > 0 && isFree(team))
    .map((team) => `${team.name} has a free week, but plays on this date`);
  return [...(date < startDate ? [`Before the season starts, on ${formatDate(startDate)}`] : []), ...busy, ...notFree];
}

/** The teams to choose from for a fixture on a date: those free that day, then those already playing (D18). */
export function teamChoices(teams: readonly Team[], fixtures: readonly Fixture[], date: string): { free: Team[]; playing: Team[] } {
  const onDate = fixtures.filter((fixture) => fixture.date === date);
  const isPlaying = (team: Team) => timesPlaying(team.teamId, onDate) > 0;
  return { free: teams.filter((team) => !isPlaying(team)), playing: teams.filter(isPlaying) };
}

export function replaceFixture(fixtures: readonly Fixture[], changed: Fixture): Fixture[] {
  return fixtures.map((fixture) => (fixture.fixtureId === changed.fixtureId ? changed : fixture));
}

export function replaceFreeWeek(freeWeeks: readonly FreeWeek[], changed: FreeWeek): FreeWeek[] {
  return freeWeeks.map((week) => (week.freeWeekId === changed.freeWeekId ? changed : week));
}

/** On another date (D49), which one that was postponed then has. */
export function rearrange(fixture: Fixture, date: string): Fixture {
  return { ...fixture, date, isPostponed: undefined };
}

/** At a neutral venue (D51), or, with null, the home team's. */
export function atVenue<T extends Pick<Fixture, "venue">>(fixture: T, venue: string | null): T {
  return { ...fixture, venue: venue?.trim() };
}

/** Without a date to be played on, though it keeps its place among the others. */
export function postpone(fixture: Fixture): Fixture {
  return { ...fixture, isPostponed: true };
}

export function swapSides(fixture: Fixture): Fixture {
  return { ...fixture, homeId: fixture.awayId, awayId: fixture.homeId };
}

/** A postponed match stays where it was: it isn't played with the others. */
const isMoved = (from: string, andLater: boolean) => (dated: { date: string; isPostponed?: true | undefined }) =>
  !dated.isPostponed && (andLater ? dated.date >= from : dated.date === from);

const counted = (count: number, one: string) => (count === 0 ? [] : [`${count} ${one}${count === 1 ? "" : "s"}`]);

/** What moveDay would move: "2 fixtures and 1 free week", or "" for nothing. */
export function movedText({ fixtures, freeWeeks }: Schedule, from: string, andLater: boolean): string {
  const moves = isMoved(from, andLater);
  return [...counted(fixtures.filter(moves).length, "fixture"), ...counted(freeWeeks.filter(moves).length, "free week")].join(" and ");
}

/** Moves a match day, free weeks too, to another date, and, with `andLater`, every later one by the same number of days (D19). */
export function moveDay({ fixtures, freeWeeks }: Schedule, from: string, to: string, andLater: boolean): Schedule {
  const days = daysBetween(from, to);
  const moves = isMoved(from, andLater);
  const move = <T extends { date: string; isPostponed?: true | undefined }>(dated: T): T => (moves(dated) ? { ...dated, date: addDays(dated.date, days) } : dated);
  return { fixtures: fixtures.map(move), freeWeeks: freeWeeks.map(move) };
}

/** Why a match day can't be moved to a date, or null if it can: one it would take with it may end up too far away. */
export function moveProblem(schedule: Schedule, from: string, to: string, andLater: boolean, startDate: string): string | null {
  const problem = dateProblem(to, startDate);
  if (problem !== null) return problem;
  const latest = matchDays(moveDay(schedule, from, to, andLater)).at(-1)!;
  return dateProblem(latest.date, startDate);
}

const LIST = new Intl.ListFormat("en-GB");

/** How many fixtures each team has, so that a missing one stands out: "2 each, except Crown B and Swan with 1". */
export function countsText(teams: readonly Team[], fixtures: readonly Fixture[]): string {
  const byCount = new Map<number, string[]>();
  for (const team of teams) {
    const count = timesPlaying(team.teamId, fixtures);
    byCount.set(count, [...(byCount.get(count) ?? []), team.name]);
  }
  // The most usual count, and of two as usual, the higher: a missing fixture is likelier than one too many.
  const [usual, ...others] = [...byCount].sort(([a, teamsA], [b, teamsB]) => teamsB.length - teamsA.length || b - a);
  const except = others.map(([count, names]) => `${LIST.format(names)} with ${count}`);
  return `${usual![0]} each${except.length === 0 ? "" : `, except ${LIST.format(except)}`}`;
}

/** Whether two lists have the same fixtures, in any order. */
export function sameFixtures(a: readonly Fixture[], b: readonly Fixture[]): boolean {
  const all = (fixtures: readonly Fixture[]) =>
    fixtures.map(({ fixtureId, date, homeId, awayId, isPostponed, venue }) => [fixtureId, date, homeId, awayId, isPostponed, venue].join()).sort().join("\n");
  return all(a) === all(b);
}

/** Whether two have the same fixtures and free weeks, in any order. */
export function sameSchedule(a: Schedule, b: Schedule): boolean {
  const all = ({ freeWeeks }: Schedule) =>
    freeWeeks
      .map((week) => JSON.stringify([week.freeWeekId, week.date, ...(week.kind === "break" ? [week.title, week.description] : [week.teamId])]))
      .sort()
      .join();
  return sameFixtures(a.fixtures, b.fixtures) && all(a) === all(b);
}

/** The same, but for their dates and venues, and whether they're postponed: all that can differ once a season is live (D12). */
export function onlyDatesDiffer(a: readonly Fixture[], b: readonly Fixture[]): boolean {
  const undated = (fixtures: readonly Fixture[]) => fixtures.map((fixture) => atVenue(rearrange(fixture, ""), null));
  return sameFixtures(undated(a), undated(b));
}
