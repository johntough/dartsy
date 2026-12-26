import type { Fixture, Team } from "@/lib/league";

/*
 * Editing a division's fixtures (spec: leagues, D18-D20). Dates are calendar dates ("2027-01-04"), added to and compared
 * in UTC, so a clock change never moves one. Nothing here changes the list it's given.
 */

/** The most fixtures in a division: 15 teams meeting 4 times. */
export const MAX_FIXTURES = 420;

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

/** An ID for a new fixture: 8 characters, as league-service keeps up to 420 in one item. */
export function newFixtureId(fixtures: readonly Fixture[], random: () => Uint8Array = () => crypto.getRandomValues(new Uint8Array(6))): string {
  for (;;) {
    const id = btoa(String.fromCharCode(...random())).replaceAll("+", "-").replaceAll("/", "_");
    if (!fixtures.some((fixture) => fixture.fixtureId === id)) return id;
  }
}

export interface MatchDay {
  date: string;
  fixtures: Fixture[];
}

/** The fixtures by date, soonest first, and within a date in the order they were added. */
export function matchDays(fixtures: readonly Fixture[]): MatchDay[] {
  const days = new Map<string, Fixture[]>();
  for (const fixture of fixtures) days.set(fixture.date, [...(days.get(fixture.date) ?? []), fixture]);
  return [...days]
    .map(([date, onDate]) => ({ date, fixtures: onDate }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

const timesPlaying = (teamId: string, fixtures: readonly Fixture[]) =>
  fixtures.filter(({ homeId, awayId }) => homeId === teamId || awayId === teamId).length;

/** What to check about a match day, though it can be saved (D20). */
export function warnings({ date, fixtures }: MatchDay, teams: readonly Team[], startDate: string): string[] {
  const busy = teams.flatMap((team) => {
    const times = timesPlaying(team.teamId, fixtures);
    return times > 1 ? [`${team.name} plays ${times === 2 ? "twice" : `${times} times`} on this date`] : [];
  });
  return [...(date < startDate ? [`Before the season starts, on ${formatDate(startDate)}`] : []), ...busy];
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

export function swapSides(fixture: Fixture): Fixture {
  return { ...fixture, homeId: fixture.awayId, awayId: fixture.homeId };
}

const isMoved = (from: string, andLater: boolean) => (fixture: Fixture) =>
  andLater ? fixture.date >= from : fixture.date === from;

/** How many fixtures moveDay would move. */
export function movedCount(fixtures: readonly Fixture[], from: string, andLater: boolean): number {
  return fixtures.filter(isMoved(from, andLater)).length;
}

/** Moves a match day to another date, and, with `andLater`, every later one by the same number of days (D19). */
export function moveDay(fixtures: readonly Fixture[], from: string, to: string, andLater: boolean): Fixture[] {
  const days = daysBetween(from, to);
  const moves = isMoved(from, andLater);
  return fixtures.map((fixture) => (moves(fixture) ? { ...fixture, date: addDays(fixture.date, days) } : fixture));
}

/** Why a match day can't be moved to a date, or null if it can: one it would take with it may end up too far away. */
export function moveProblem(fixtures: readonly Fixture[], from: string, to: string, andLater: boolean, startDate: string): string | null {
  const problem = dateProblem(to, startDate);
  if (problem !== null) return problem;
  const latest = matchDays(moveDay(fixtures, from, to, andLater)).at(-1)!;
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
    fixtures.map(({ fixtureId, date, homeId, awayId }) => [fixtureId, date, homeId, awayId].join()).sort().join("\n");
  return all(a) === all(b);
}

/** The same, but for their dates: all that can differ once a season is live (D12). */
export function onlyDatesDiffer(a: readonly Fixture[], b: readonly Fixture[]): boolean {
  const undated = (fixtures: readonly Fixture[]) => fixtures.map((fixture) => ({ ...fixture, date: "" }));
  return sameFixtures(undated(a), undated(b));
}
