"use client";

import { useEffect } from "react";
import { BarChart3, CircleDot, Crosshair, Flag, Loader2, Target, Trophy } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useApp } from "@/components/app-provider";
import Bobs27HistoryPage from "@/components/bobs-27-history-page";
import CricketHistoryPage from "@/components/cricket-history-page";
import Finish121HistoryPage from "@/components/finish-121-history-page";
import GameHistoryPage from "@/components/game-history-page";
import LifetimeStatsPage from "@/components/lifetime-stats-page";
import MenuTile from "@/components/menu-tile";
import RoundTheBoardHistoryPage from "@/components/round-the-board-history-page";
import TabScreen from "@/components/tab-screen";
import { useHeadingFocus } from "@/hooks/use-heading-focus";

/**
 * Stats, the fourth tab: a way to each of the player's looks back, every one a screen of its own: the match history,
 * each practice game's history, and lifetime stats.
 */
export default function StatsScreen() {
  const { open } = useApp();
  return (
    <TabScreen>
      <h1 className="sr-only">Stats</h1>
      <nav aria-label="Stats" className="flex w-full max-w-2xl flex-col gap-3 p-4">
        <MenuTile icon={Trophy} label="Match History" detail="Every match you've finished, leg by leg." onClick={() => open("/stats/matches")} />
        <MenuTile
          icon={Crosshair}
          label="Round The Board History"
          detail="Every game you've finished, and your best."
          onClick={() => open("/stats/round-the-board")}
        />
        <MenuTile
          icon={Target}
          label="Bob's 27 History"
          detail="Every game's score and grade, and your best."
          onClick={() => open("/stats/bobs-27")}
        />
        <MenuTile
          icon={Flag}
          label="121 Finish History"
          detail="Every game's highest checkout, and your best."
          onClick={() => open("/stats/121-finish")}
        />
        <MenuTile
          icon={CircleDot}
          label="Cricket History"
          detail="Every game against the bot, its score and MPR, and your best."
          onClick={() => open("/stats/cricket")}
        />
        <MenuTile icon={BarChart3} label="Lifetime Stats" detail="Your all-time performance overview." onClick={() => open("/stats/lifetime")} />
      </nav>
    </TabScreen>
  );
}

/** The player's lifetime stats (/stats/lifetime), under Stats: loaded afresh each time it's shown. */
export function LifetimeStatsScreen() {
  const { game, back } = useApp();
  const { isLoggedIn, loadLifetimeStats, lifetimeStats } = game;
  useHeadingFocus(lifetimeStats === null);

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
        <LifetimeStatsPage stats={lifetimeStats} onBack={() => back("/stats")} />
      )}
    </TabScreen>
  );
}

/** The player's finished matches, Match History (/stats/matches), under Stats. One of them is ?match=<its ID>. */
export function MatchHistoryScreen() {
  const { back, deepen } = useApp();
  const matchId = useSearchParams().get("match");
  return (
    <TabScreen>
      <GameHistoryPage
        matchId={matchId}
        onOpenMatch={(chosen) => deepen(`/stats/matches?match=${encodeURIComponent(chosen)}`)}
        onBackToList={() => back("/stats/matches")}
        onBack={() => back("/stats")}
      />
    </TabScreen>
  );
}

/** Round the Board's finished games (/stats/round-the-board), under Stats. */
export function RoundTheBoardHistoryScreen() {
  const { back } = useApp();
  return (
    <TabScreen>
      <RoundTheBoardHistoryPage onBack={() => back("/stats")} />
    </TabScreen>
  );
}

/** Bob's 27's finished games (/stats/bobs-27), under Stats. */
export function Bobs27HistoryScreen() {
  const { back } = useApp();
  return (
    <TabScreen>
      <Bobs27HistoryPage onBack={() => back("/stats")} />
    </TabScreen>
  );
}

/** 121 Finish's finished games (/stats/121-finish), under Stats. */
export function Finish121HistoryScreen() {
  const { back } = useApp();
  return (
    <TabScreen>
      <Finish121HistoryPage onBack={() => back("/stats")} />
    </TabScreen>
  );
}

/** Cricket's finished games (/stats/cricket), under Stats. */
export function CricketHistoryScreen() {
  const { back } = useApp();
  return (
    <TabScreen>
      <CricketHistoryPage onBack={() => back("/stats")} />
    </TabScreen>
  );
}
