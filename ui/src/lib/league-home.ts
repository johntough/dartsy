import { activeFixtures, formatDate, type MatchDay, matchDays } from "@/lib/fixtures";
import {
  type Fixture,
  type FreeWeek,
  type Invitation,
  type League,
  type LeagueSummary,
  leaguePath,
  MAX_ADMINISTRATORS,
  MAX_INVITATIONS,
  MAX_SEASONS,
  type PlayedDivision,
  type PlayedResult,
  type Season,
  type SeasonStatus,
} from "@/lib/league";
import { normaliseKey } from "@/lib/venues";

/*
 * What a league's page shows, and what can be done from it (spec: leagues, D3, D24, D30-D32, D42, D45, D46). The table
 * and stats are worked out by league-service; this only decides how they're laid out.
 */

export const LEAGUE_TABS = ["table", "fixtures", "results", "stats"] as const;

export type LeagueTab = (typeof LEAGUE_TABS)[number];

/** What a league's page is showing: kept in its URL, so Back and a refresh return to it. */
export interface LeagueView {
  season: Season;
  /** 1 is the top. */
  division: number;
  tab: LeagueTab;
}

/** What a URL asks for, or else the current season, Division 1 and the table. Null for a league with no season. */
export function viewFrom(league: League, query: URLSearchParams): LeagueView | null {
  const find = (seasonId: string | null) => league.seasons.find((season) => season.seasonId === seasonId);
  const season = find(query.get("season")) ?? find(league.currentSeasonId);
  if (season === undefined) return null;
  const divisions = Array.from({ length: season.divisionCount }, (_, index) => index + 1);
  const division = divisions.find((number) => String(number) === query.get("division")) ?? 1;
  const tab = LEAGUE_TABS.find((other) => other === query.get("tab"));
  return { season, division, tab: tab ?? "table" };
}

/** The URL for a view of a league: only what isn't the first thing shown. */
export function viewPath(address: string, league: League, { season, division, tab }: LeagueView): string {
  const query = new URLSearchParams();
  if (season.seasonId !== league.currentSeasonId) query.set("season", season.seasonId);
  if (division !== 1) query.set("division", String(division));
  if (tab !== "table") query.set("tab", tab);
  return query.size === 0 ? leaguePath(address) : `${leaguePath(address)}?${query}`;
}

/** The view of another season: the same tab, and the same division if it has one. */
export function withSeason(view: LeagueView, season: Season): LeagueView {
  return { ...view, season, division: view.division <= season.divisionCount ? view.division : 1 };
}

export const STATUS_LABELS: Record<SeasonStatus, string> = { draft: "Draft", live: "Live", complete: "Finished" };

/** Today's date where the browser is, as fixtures have theirs. */
export function calendarDate(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const RECENT_MS = 300 * 24 * 60 * 60 * 1000;

/** "Mon 11 Jan", with its year if that's not obvious: "Mon 11 Jan 2027" once it's most of a year away. */
export function matchDate(date: string, today: string): string {
  const full = formatDate(date);
  return Math.abs(Date.parse(date) - Date.parse(today)) < RECENT_MS ? full.slice(0, -5) : full;
}

/**
 * The matches that count for nothing, by ID, as one of their teams was removed (D50). One whose result still counts isn't:
 * those that don't aren't among the results.
 */
export function voidMatches({ teams, fixtures, results }: Pick<PlayedDivision, "teams" | "fixtures" | "results">): Set<string> {
  const counted = new Set([...activeFixtures(fixtures, teams), ...results].map(({ fixtureId }) => fixtureId));
  return new Set(fixtures.map(({ fixtureId }) => fixtureId).filter((fixtureId) => !counted.has(fixtureId)));
}

/** Without those of a team that was removed. */
const activeFreeWeeks = ({ teams, freeWeeks }: PlayedDivision) =>
  freeWeeks.filter((week) => week.kind === "break" || teams.some(({ teamId, removal }) => teamId === week.teamId && removal === undefined));

/**
 * Fixtures without a result, soonest first, so that an overdue one stays at the top (D45). With them, free weeks and void
 * matches whose date hasn't gone: nothing's entered for one, so its date alone moves it to the results (D47, D50).
 */
export function unplayedDays(division: PlayedDivision, today: string): MatchDay[] {
  const { fixtures, results } = division;
  const played = new Set(results.map((result) => result.fixtureId));
  const isVoid = voidMatches(division);
  return matchDays({
    fixtures: fixtures.filter(({ fixtureId, date }) => !played.has(fixtureId) && !(isVoid.has(fixtureId) && date < today)),
    freeWeeks: activeFreeWeeks(division).filter((week) => week.date >= today),
  });
}

export interface PlayedMatch {
  fixture: Fixture;
  /** Null if it's void. */
  result: PlayedResult | null;
}

export interface PlayedDay {
  date: string;
  matches: PlayedMatch[];
  freeWeeks: FreeWeek[];
}

/** Those with one, and free weeks and void matches that have gone, latest first. */
export function playedDays(division: PlayedDivision, today: string): PlayedDay[] {
  const { fixtures, results } = division;
  const isVoid = voidMatches(division);
  const byFixture = new Map(results.map((result) => [result.fixtureId, result]));
  return matchDays({
    fixtures: fixtures.filter(({ fixtureId, date }) => byFixture.has(fixtureId) || (isVoid.has(fixtureId) && date < today)),
    freeWeeks: activeFreeWeeks(division).filter((week) => week.date < today),
  })
    .map((day) => ({
      date: day.date,
      matches: day.fixtures.map((fixture) => ({ fixture, result: byFixture.get(fixture.fixtureId) ?? null })),
      freeWeeks: day.freeWeeks,
    }))
    .reverse();
}

/**
 * What's said beside a date in a live season's fixtures: that it's gone by without a score, or is the next to be played.
 * Neither is so of one with only free weeks, or matches that are postponed or void.
 */
export function dayNote(date: string, days: readonly MatchDay[], today: string, isVoid: ReadonlySet<string> = new Set()): "Overdue" | "Next" | null {
  const played = days.filter(({ fixtures }) => fixtures.some(({ fixtureId, isPostponed }) => !isPostponed && !isVoid.has(fixtureId))).map((day) => day.date);
  if (date < today) return played.includes(date) ? "Overdue" : null;
  return played.find((other) => other >= today) === date ? "Next" : null;
}

/** "2", or "2=" when it's shared (D26). */
export const placeText = ({ position, isShared }: { position: number; isShared: boolean }) => `${position}${isShared ? "=" : ""}`;

/** "+5", "−3" with a real minus sign, or "0". */
export function differenceText(difference: number): string {
  if (difference < 0) return `−${-difference}`;
  return difference === 0 ? "0" : `+${difference}`;
}

/** The leagues whose names contain what's typed, as venues are searched for (D3). All of them for nothing typed. */
export function matchLeagues(leagues: readonly LeagueSummary[], typed: string): LeagueSummary[] {
  const key = normaliseKey(typed);
  return leagues.filter((league) => normaliseKey(league.name).includes(key));
}

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** "Winter 2026/27 · 3 divisions · 24 teams", saying when a season is a draft. */
export function summaryText({ season, divisionCount, teamCount }: LeagueSummary): string {
  const name = season === null ? "No season yet" : season.status === "draft" ? `${season.name} (draft)` : season.name;
  return [name, counted(divisionCount, "division"), counted(teamCount, "team")].join(" · ");
}

/** What an administrator can do now, for the season showing (D11-D14, D37, D46). */
export interface ManageActions {
  createSeason: boolean;
  /** Its fixtures: all of them in a draft, only dates and free weeks once it's live. */
  editFixtures: boolean;
  renameTeams: boolean;
  /** Or put one back (D50). */
  removeTeam: boolean;
  finish: boolean;
  /** Once it has finished (D48). */
  addPlayOff: boolean;
  reopen: boolean;
  /** Only if there turn out to be no results in any division. */
  backToDraft: boolean;
  deleteDraft: boolean;
  deleteLeague: boolean;
}

export function manageActions({ seasons, role }: League, season: Season | null): ManageActions {
  const has = (status: SeasonStatus) => seasons.some((other) => other.status === status);
  const status = season?.status;
  return {
    createSeason: !has("draft") && seasons.length < MAX_SEASONS,
    editFixtures: status === "draft" || status === "live",
    renameTeams: status === "draft" || status === "live",
    removeTeam: status === "live",
    finish: status === "live",
    addPlayOff: status === "complete",
    reopen: status === "complete" && !has("live"),
    backToDraft: status === "live" && !has("draft"),
    deleteDraft: status === "draft",
    deleteLeague: role === "creator",
  };
}

/** How many matches of some divisions have been played, and how many haven't: void ones are neither. */
export function matchCounts(divisions: readonly PlayedDivision[]): { played: number; unplayed: number } {
  const played = divisions.reduce((sum, { results }) => sum + results.length, 0);
  const all = divisions.reduce((sum, division) => sum + division.fixtures.length - voidMatches(division).size, 0);
  return { played, unplayed: all - played };
}

/** Those that can still be used: an expired one stays in the list until another is made. */
export function usableInvitations(invitations: readonly Invitation[], now: Date): Invitation[] {
  return invitations.filter(({ expiresAt }) => Date.parse(expiresAt) > now.getTime());
}

/** "Expires in 3 days", counting part of a day as one. */
export function expiryText({ expiresAt }: Invitation, now: Date): string {
  const days = Math.ceil((Date.parse(expiresAt) - now.getTime()) / (24 * 60 * 60 * 1000));
  return days <= 1 ? "Expires within a day" : `Expires in ${days} days`;
}

/** Why no one else can be invited, or null if they can (D42). `invitations` are the usable ones. */
export function inviteProblem(administrators: number, invitations: number): string | null {
  if (invitations >= MAX_INVITATIONS) return `You have ${MAX_INVITATIONS} unused invitations, the most there can be. Cancel one to make another.`;
  if (administrators + invitations >= MAX_ADMINISTRATORS) {
    return `A league can have ${MAX_ADMINISTRATORS} administrators, counting unused invitations.`;
  }
  return null;
}
