"use client";

import CricketVisits from "@/components/cricket-visits";
import PracticeHistoryPage from "@/components/practice-history-page";
import { cricketBotLevel } from "@/lib/bot/cricket-levels";
import { closingOrder, formatMpr, replay, targetName } from "@/lib/cricket";
import { fetchCricketHistoryPage } from "@/lib/cricket-requests";
import type { CricketHistoryEntry, CricketHistoryPage as HistoryPage } from "@/lib/types";
import { cn } from "@/lib/utils";

/** A game's MPR, as the server works out the best: marks per three darts, in hundredths. */
const hundredthsOf = ({ marks, darts }: CricketHistoryEntry) => (darts === 0 ? 0 : Math.round((marks / darts) * 300));

/**
 * The Cricket history (spec: cricket, D22): each game's result against which bot, the score and MPR, the personal best
 * being the highest MPR, won or lost (D21); and in a game's detail, when each target was closed and every visit.
 */
export default function CricketHistoryPage({ onBack }: { onBack: () => void }) {
  return (
    <PracticeHistoryPage<CricketHistoryEntry, HistoryPage>
      name="Cricket"
      title="Cricket History"
      fetchPage={fetchCricketHistoryPage}
      isBest={(game, { best }) => best !== null && hundredthsOf(game) === best}
      renderFigures={(game) => (
        <>
          <span className="flex flex-col text-left">
            <span className={cn("text-base font-bold", game.won ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-300")}>
              {game.won ? "Won" : "Lost"}
            </span>
            <span className="text-sm text-muted-foreground">
              {game.points}–{game.botPoints} · L{game.botLevel}
            </span>
          </span>
          <span className="w-16 text-right text-lg font-bold">{formatMpr(hundredthsOf(game) / 100)}</span>
        </>
      )}
      renderDetail={(game) => {
        const order = closingOrder(replay(game.firstThrower, game.visits).standing.player);
        const level = cricketBotLevel(game.botLevel);
        return (
          <>
            <p className="mb-2 text-center text-lg">
              <span className="font-bold">{game.won ? "Won" : "Lost"}</span> {game.points}–{game.botPoints} against {level.label}{" "}
              bot (level {level.level}), <span className="font-bold">{formatMpr(hundredthsOf(game) / 100)}</span> marks per
              round in {game.darts} darts
            </p>
            {order.length > 0 && (
              <p className="mb-4 text-center text-muted-foreground">
                Closed {order.map(({ target, dart }) => `${targetName(target)} (dart ${dart})`).join(", ")}
              </p>
            )}
            <CricketVisits firstThrower={game.firstThrower} visits={game.visits} />
          </>
        );
      }}
      onBack={onBack}
    />
  );
}
