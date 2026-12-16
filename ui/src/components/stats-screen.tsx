"use client";

import { useEffect } from "react";
import { ChevronRight, History, Loader2 } from "lucide-react";
import { useApp } from "@/components/app-provider";
import GameHistoryPage from "@/components/game-history-page";
import LifetimeStatsPage from "@/components/lifetime-stats-page";
import TabScreen from "@/components/tab-screen";
import { Button } from "@/components/ui/button";

/** Stats, the fourth tab: lifetime stats, loaded afresh each time it's shown, and the way to the match history. */
export default function StatsScreen() {
  const { game, open } = useApp();
  const { isLoggedIn, loadLifetimeStats, lifetimeStats } = game;

  useEffect(() => {
    if (isLoggedIn) void loadLifetimeStats();
  }, [isLoggedIn, loadLifetimeStats]);

  return (
    <TabScreen>
      {lifetimeStats === null ? (
        <div className="flex flex-1 items-center justify-center" role="status" aria-label="Loading your stats">
          <Loader2 className="h-10 w-10 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <LifetimeStatsPage stats={lifetimeStats}>
          <Button variant="outline" onClick={() => open("/stats/matches")} className="mt-6 h-14 w-full justify-start gap-3 px-4 text-lg">
            <History className="h-6 w-6" />
            <span className="flex-1 text-left">Game History</span>
            <ChevronRight className="h-6 w-6 text-muted-foreground" />
          </Button>
        </LifetimeStatsPage>
      )}
    </TabScreen>
  );
}

/** The player's finished matches, Game History (/stats/matches), under Stats. */
export function MatchHistoryScreen() {
  const { game, back } = useApp();
  return (
    <TabScreen>
      <GameHistoryPage playerLocation={game.profile.location} onBack={() => back("/stats")} />
    </TabScreen>
  );
}
