"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useApp } from "@/components/app-provider";
import MatchMenu from "@/components/match-menu";
import MatchScorer from "@/components/match-scorer";
import { TaskScreen } from "@/components/tab-screen";
import { useHeadingFocus } from "@/hooks/use-heading-focus";

/**
 * The match (/match), full screen: no header or bar, its actions in its menu. On a refresh it waits for the stored
 * match to be restored. Ending or leaving a won match goes back to where it was opened from; opened with no match to
 * restore (a link, or a refresh after it ended), it's Play.
 */
export default function MatchScreen() {
  return (
    <TaskScreen>
      <Match />
    </TaskScreen>
  );
}

function Match() {
  const { game, swap, back } = useApp();
  const { gameConfig, isGameStarted, isRestoring, showAverage, toggleShowAverage, toggleStatsScreen, startNewMatch, handleLogout } = game;
  const hasMatch = isGameStarted && gameConfig !== null;
  useHeadingFocus(hasMatch);
  const [hadMatch, setHadMatch] = useState(hasMatch);
  if (hasMatch && !hadMatch) setHadMatch(true);

  // Nothing to show or restore: Play, in this screen's place, so Back doesn't return to it.
  useEffect(() => {
    if (!hasMatch && !hadMatch && !isRestoring) swap("/");
  }, [hasMatch, hadMatch, isRestoring, swap]);

  const leave = () => {
    startNewMatch();
    back("/");
  };

  // Just ended, while going back.
  if (!hasMatch && hadMatch) return null;
  if (!hasMatch) {
    return (
      <div className="flex min-h-[100dvh] w-full items-center justify-center bg-secondary" role="status" aria-label="Loading the match">
        <Loader2 className="h-10 w-10 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <MatchScorer
      scorer={game}
      onLeave={leave}
      menu={
        <MatchMenu
          showAverage={showAverage}
          onToggleAverage={toggleShowAverage}
          onShowMatchStats={toggleStatsScreen}
          onResetGame={leave}
          onLogout={handleLogout}
        />
      }
    />
  );
}
