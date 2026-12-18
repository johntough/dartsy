"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useGame } from "@/hooks/use-game";
import { useRoundTheBoard } from "@/hooks/use-round-the-board";
import { useSignedInUser } from "@/hooks/use-signed-in-user";
import { takeReturnTo } from "@/lib/return-to";
import { START_LOCATIONS, type TabLocations, visit } from "@/lib/tabs";

interface AppContextValue {
  game: ReturnType<typeof useGame>;
  roundTheBoard: ReturnType<typeof useRoundTheBoard>;
  /** Where each tab was last (lib/tabs.ts). */
  tabLocations: TabLocations;
  /** Goes to a screen, adding it to the history. */
  open: (href: string) => void;
  /** Goes to a screen in place of this one: Back then skips this one (a finished match, a created tournament). */
  swap: (href: string) => void;
  /** Back, as the browser's: or, when this is the first screen the app showed, to `fallback`. */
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
 * What every screen shares, kept for as long as the app is open: the signed-in player, their match and their Round the
 * Board game (one of each, wherever they are in the app), and where each tab was.
 */
export default function AppProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const location = query === "" ? pathname : `${pathname}?${query}`;

  const game = useGame();
  // Here, not on a screen, so it keeps listening whichever screen is showing.
  useSignedInUser(game.setIsLoggedIn, game.setProfile);
  const roundTheBoard = useRoundTheBoard(game.isLoggedIn ? game.profile.idpSubject : "");

  // Kept as each screen is shown, not as a link is followed: Back and the browser's own buttons count too. And whether
  // the app has moved on from the screen it opened on: if not, Back would leave the app, so `back` doesn't.
  const [tabLocations, setTabLocations] = useState<TabLocations>(() => visit(START_LOCATIONS, location));
  const [shownLocation, setShownLocation] = useState(location);
  const [hasMoved, setHasMoved] = useState(false);
  if (shownLocation !== location) {
    setShownLocation(location);
    setHasMoved(true);
    setTabLocations((locations) => visit(locations, location));
  }

  const back = useCallback(
    (fallback: string) => (hasMoved ? router.back() : router.replace(fallback)),
    [hasMoved, router],
  );
  const open = useCallback((href: string) => router.push(href), [router]);
  const swap = useCallback((href: string) => router.replace(href), [router]);

  // Signed in from a shared tournament's page (spec: tournaments, D17): Cognito returns everyone to the home page.
  useEffect(() => {
    if (!game.isLoggedIn) return;
    const returnTo = takeReturnTo();
    if (returnTo !== null) router.replace(returnTo);
  }, [game.isLoggedIn, router]);

  return (
    <AppContext.Provider value={{ game, roundTheBoard, tabLocations, open, swap, back }}>
      {children}
    </AppContext.Provider>
  );
}
