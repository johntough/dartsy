"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useBobs27 } from "@/hooks/use-bobs-27";
import { useCricket } from "@/hooks/use-cricket";
import { useFinish121 } from "@/hooks/use-finish-121";
import { useGame } from "@/hooks/use-game";
import { useRoundTheBoard } from "@/hooks/use-round-the-board";
import { useSignedInUser } from "@/hooks/use-signed-in-user";
import { takeReturnTo } from "@/lib/return-to";
import { START_LOCATIONS, type TabLocations, visit } from "@/lib/tabs";
import { arrived, backFrom, opened, startTrail, swapped, switchedTab } from "@/lib/trail";

interface AppContextValue {
  game: ReturnType<typeof useGame>;
  roundTheBoard: ReturnType<typeof useRoundTheBoard>;
  bobs27: ReturnType<typeof useBobs27>;
  finish121: ReturnType<typeof useFinish121>;
  cricket: ReturnType<typeof useCricket>;
  /** Where each tab was last (lib/tabs.ts). */
  tabLocations: TabLocations;
  /** Goes to a screen, adding it to the history. */
  open: (href: string) => void;
  /** Goes to a screen in place of this one: Back then skips this one (a finished match, a created tournament). */
  swap: (href: string) => void;
  /** Goes to a tab's screen, from the bottom bar: adds it to the history, but its Back isn't the tab just left. */
  switchTab: (href: string) => void;
  /** Back to the screen this one was opened from (lib/trail.ts): or, when there's none, to `fallback`. */
  back: (fallback: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

/** The app's state, shared by every screen: in a layout, so moving between tabs and screens keeps it. */
export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (value === null) throw new Error("useApp is used outside AppProvider");
  return value;
}

/**
 * What every screen shares, kept for as long as the app is open: the signed-in player, their match and their
 * practice games (one of each, wherever they are in the app), and where each tab was.
 */
export default function AppProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const location = query === "" ? pathname : `${pathname}?${query}`;

  const game = useGame();
  // Here, not on a screen, so it keeps listening whichever screen is showing.
  useSignedInUser(game.setIsLoggedIn, game.setProfile);
  const subject = game.isLoggedIn ? game.profile.idpSubject : "";
  const roundTheBoard = useRoundTheBoard(subject);
  const bobs27 = useBobs27(subject);
  const finish121 = useFinish121(subject);
  const cricket = useCricket(subject);

  // Kept as each screen is shown, not as a link is followed: Back and the browser's own buttons count too. And what's
  // behind the screen showing, for `back`.
  const [tabLocations, setTabLocations] = useState<TabLocations>(() => visit(START_LOCATIONS, location));
  const [shownLocation, setShownLocation] = useState(location);
  const [trail, setTrail] = useState(() => startTrail(location));
  if (shownLocation !== location) {
    setShownLocation(location);
    setTrail((before) => arrived(before, location));
    setTabLocations((locations) => visit(locations, location));
  }

  const open = useCallback(
    (href: string) => {
      setTrail((before) => opened(before, href));
      router.push(href);
    },
    [router],
  );
  const swap = useCallback(
    (href: string) => {
      setTrail((before) => swapped(before, href));
      router.replace(href);
    },
    [router],
  );
  const switchTab = useCallback(
    (href: string) => {
      setTrail((before) => switchedTab(before, href));
      router.push(href);
    },
    [router],
  );
  const back = useCallback(
    (fallback: string) => {
      const to = backFrom(trail, fallback);
      if (to === "history") router.back();
      else swap(to.swap);
    },
    [router, swap, trail],
  );

  // Signed in from a shared tournament's page (spec: tournaments, D17): Cognito returns everyone to the home page.
  useEffect(() => {
    if (!game.isLoggedIn) return;
    const returnTo = takeReturnTo();
    if (returnTo !== null) router.replace(returnTo);
  }, [game.isLoggedIn, router]);

  return (
    <AppContext.Provider value={{ game, roundTheBoard, bobs27, finish121, cricket, tabLocations, open, swap, switchTab, back }}>
      {children}
    </AppContext.Provider>
  );
}
