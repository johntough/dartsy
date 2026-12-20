"use client";

import { useEffect } from "react";
import { BarChart3, ChevronRight, Crosshair, Flag, Loader2, Target, Trophy } from "lucide-react";
import { useApp } from "@/components/app-provider";
import Bobs27HistoryPage from "@/components/bobs-27-history-page";
import Finish121HistoryPage from "@/components/finish-121-history-page";
import GameHistoryPage from "@/components/game-history-page";
import LifetimeStatsPage from "@/components/lifetime-stats-page";
import RoundTheBoardHistoryPage from "@/components/round-the-board-history-page";
import TabScreen from "@/components/tab-screen";
import { Button } from "@/components/ui/button";

/**
 * Stats, the fourth tab: a way to each of the player's looks back, every one a screen of its own: the match history,
 * each practice game's history, and lifetime stats.
 */
export default function StatsScreen() {
  const { open } = useApp();
  return (
    <TabScreen>
      <nav aria-label="Stats" className="flex w-full max-w-2xl flex-col gap-3 p-4">
        <StatsLink icon={Trophy} label="Match History" detail="Every match you've finished, leg by leg." onClick={() => open("/stats/matches")} />
        <StatsLink
          icon={Crosshair}
          label="Round The Board History"
          detail="Every game you've finished, and your best."
          onClick={() => open("/stats/round-the-board")}
        />
        <StatsLink
          icon={Target}
          label="Bob's 27 History"
          detail="Every game's score and grade, and your best."
          onClick={() => open("/stats/bobs-27")}
        />
        <StatsLink
          icon={Flag}
          label="121 Finish History"
          detail="Every game's highest checkout, and your best."
          onClick={() => open("/stats/121-finish")}
        />
        <StatsLink icon={BarChart3} label="Lifetime Stats" detail="Your all-time performance overview." onClick={() => open("/stats/lifetime")} />
      </nav>
    </TabScreen>
  );
}

interface StatsLinkProps {
  icon: typeof Trophy;
  label: string;
  /** Beneath the label: what's there. */
  detail: string;
  onClick: () => void;
}

function StatsLink({ icon: Icon, label, detail, onClick }: StatsLinkProps) {
  return (
    <Button variant="outline" onClick={onClick} className="h-auto w-full justify-start gap-4 bg-card px-4 py-4 text-left shadow-md">
      <Icon className="size-7 shrink-0 text-primary" />
      {/* Spaced, so the button's name (read from its text, all of it, for voice control) reads as words. */}
      <span className="min-w-0 flex-1 whitespace-normal">
        <span className="block text-lg font-semibold">{label}</span>{" "}
        <span className="block text-sm font-normal text-muted-foreground">{detail}</span>
      </span>
      <ChevronRight className="size-6 shrink-0 text-muted-foreground" />
    </Button>
  );
}

/** The player's lifetime stats (/stats/lifetime), under Stats: loaded afresh each time it's shown. */
export function LifetimeStatsScreen() {
  const { game, back } = useApp();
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
        <LifetimeStatsPage stats={lifetimeStats} onBack={() => back("/stats")} />
      )}
    </TabScreen>
  );
}

/** The player's finished matches, Match History (/stats/matches), under Stats. */
export function MatchHistoryScreen() {
  const { game, back } = useApp();
  return (
    <TabScreen>
      <GameHistoryPage playerLocation={game.profile.location} onBack={() => back("/stats")} />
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
