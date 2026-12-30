/*
 * The bottom navigation bar's tabs, each a route of its own so Back and links work as in a native app. Screens within
 * a tab (a venue's tournaments, the match history) are routes under it. Full-screen tasks (a match, its setup, a
 * practice game, making a tournament or a league, the profile) have no bar.
 */

export type TabId = "play" | "practice" | "tournaments" | "leagues" | "stats";

export interface Tab {
  id: TabId;
  label: string;
  /** The tab's first screen. */
  root: string;
  /**
   * Whether its button always goes to its first screen, never back to where it was: Stats, whose screens are opened
   * from other tabs too (Play's tiles, a practice game's View History), so the tab would otherwise return to one of
   * them, its Back then leaving Stats.
   */
  alwaysStarts?: true;
}

export const TABS: readonly Tab[] = [
  { id: "play", label: "Play", root: "/" },
  { id: "practice", label: "Practice", root: "/practice" },
  { id: "tournaments", label: "Tournaments", root: "/tournaments" },
  { id: "leagues", label: "Leagues", root: "/leagues" },
  { id: "stats", label: "Stats", root: "/stats", alwaysStarts: true },
];

/** Routes shown full screen, without the bar: tasks a player finishes or leaves, never somewhere a tab returns to. */
const TASKS = [
  "/match",
  "/new-match",
  "/practice/round-the-board",
  "/practice/bobs-27",
  "/practice/121-finish",
  "/practice/cricket",
  "/tournaments/new",
  "/tournaments/join",
  "/leagues/new",
  "/leagues/join",
  "/leagues/season/new",
  "/leagues/season/fixtures",
  "/profile",
];

const firstSegment = (pathname: string) => pathname.split("/")[1] ?? "";

/** The tab a path belongs to: a tournament's own page (/tournament?id=…) is under Tournaments; anything else, Play. */
export function tabOf(pathname: string): TabId {
  switch (firstSegment(pathname)) {
    case "practice":
      return "practice";
    case "tournament":
    case "tournaments":
      return "tournaments";
    case "leagues":
      return "leagues";
    case "stats":
      return "stats";
    default:
      return "play";
  }
}

/** Whether a path is a full-screen task: shown without the bar, and not where its tab goes back to. */
export function isTask(pathname: string): boolean {
  return TASKS.includes(pathname);
}

/** Where each tab was last, so going back to a tab returns there. */
export type TabLocations = Readonly<Record<TabId, string>>;

export const START_LOCATIONS: TabLocations = Object.fromEntries(TABS.map((tab) => [tab.id, tab.root])) as TabLocations;

/** The locations after visiting `location` (a path and query): its tab's is updated, unless it's a task. */
export function visit(locations: TabLocations, location: string): TabLocations {
  const pathname = location.split("?")[0]!;
  if (isTask(pathname)) return locations;
  const tab = tabOf(pathname);
  return locations[tab] === location ? locations : { ...locations, [tab]: location };
}

/**
 * Where a tab's button goes: where that tab was last; or, for the tab already showing, its first screen (tapping the
 * current tab goes back to its start, as native tab bars do); or, for a tab that always starts, its first screen.
 */
export function tabHref(tab: Tab, currentTab: TabId, locations: TabLocations): string {
  return tab.id === currentTab || tab.alwaysStarts === true ? tab.root : locations[tab.id];
}
