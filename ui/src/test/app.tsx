import { usePathname } from "next/navigation";
import AppLayout from "@/app/(app)/layout";
import HomePage from "@/app/(app)/page";
import { AdministratorsScreen, JoinLeagueScreen, LeagueScreen, LeaguesScreen } from "@/components/league-pages";
import { FixturesScreen, NewLeagueScreen, NewSeasonScreen } from "@/components/league-screens";
import MatchScreen from "@/components/match-screen";
import NewMatchScreen from "@/components/new-match-screen";
import PracticeScreen, { Bobs27Screen, CricketScreen, Finish121Screen, RoundTheBoardScreen } from "@/components/practice-screen";
import ProfileScreen from "@/components/profile-screen";
import StatsScreen, { Bobs27HistoryScreen, CricketHistoryScreen, Finish121HistoryScreen, LifetimeStatsScreen, MatchHistoryScreen, RoundTheBoardHistoryScreen } from "@/components/stats-screen";
import TournamentPage from "@/components/tournament-page";
import WatchScreen from "@/components/watch-screen";
import TournamentsScreen, { JoinTournamentScreen, NewTournamentScreen, TournamentAdministratorsScreen, TournamentPlayersScreen, VenueTournamentsScreen } from "@/components/tournaments-screen";

/**
 * The app's routes, as src/app/(app)/ has them (routes.test.ts checks they match): what Next would show at each path.
 * Tests drive the fake router (fake-router.ts); `App` shows the screen for its path inside the app's real layout,
 * which stays as the screens change, as Next keeps it.
 */
export const ROUTES: Record<string, () => React.ReactNode> = {
  "/": HomePage,
  "/match": MatchScreen,
  "/new-match": NewMatchScreen,
  "/practice": PracticeScreen,
  "/practice/round-the-board": RoundTheBoardScreen,
  "/practice/bobs-27": Bobs27Screen,
  "/practice/121-finish": Finish121Screen,
  "/practice/cricket": CricketScreen,
  "/tournaments": TournamentsScreen,
  "/tournaments/new": NewTournamentScreen,
  "/tournaments/join": JoinTournamentScreen,
  "/tournaments/venue": VenueTournamentsScreen,
  "/tournament": TournamentPage,
  "/tournament/administrators": TournamentAdministratorsScreen,
  "/tournament/players": TournamentPlayersScreen,
  "/tournament/watch": WatchScreen,
  "/leagues": LeaguesScreen,
  "/leagues/[address]": LeagueScreen,
  "/leagues/[address]/administrators": AdministratorsScreen,
  "/leagues/join": JoinLeagueScreen,
  "/leagues/new": NewLeagueScreen,
  "/leagues/season/new": NewSeasonScreen,
  "/leagues/season/fixtures": FixturesScreen,
  "/stats": StatsScreen,
  "/stats/lifetime": LifetimeStatsScreen,
  "/stats/matches": MatchHistoryScreen,
  "/stats/round-the-board": RoundTheBoardHistoryScreen,
  "/stats/bobs-27": Bobs27HistoryScreen,
  "/stats/121-finish": Finish121HistoryScreen,
  "/stats/cricket": CricketHistoryScreen,
  "/profile": ProfileScreen,
};

/** The route a path is at: its own, or else a league's address. */
const routeOf = (pathname: string) => (pathname in ROUTES ? pathname : pathname.replace(/^\/leagues\/[^/]+/, "/leagues/[address]"));

function Screen() {
  const Route = ROUTES[routeOf(usePathname())];
  return Route ? <Route /> : <p>No route</p>;
}

export function App() {
  return (
    <AppLayout>
      <Screen />
    </AppLayout>
  );
}
