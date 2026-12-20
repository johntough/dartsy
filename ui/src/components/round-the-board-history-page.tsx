"use client";

import PracticeHistoryPage from "@/components/practice-history-page";
import RoundTheBoardDoubles from "@/components/round-the-board-doubles";
import { DOUBLES, percentage } from "@/lib/round-the-board";
import { fetchRoundTheBoardHistoryPage } from "@/lib/round-the-board-requests";
import type { RoundTheBoardHistoryEntry, RoundTheBoardHistoryPage as HistoryPage } from "@/lib/types";

/**
 * The Round the Board history (spec: round-the-board, History): each game's darts and success rate, the personal best
 * being the fewest darts (D23), and in a game's detail, every double, 1 to 20.
 */
export default function RoundTheBoardHistoryPage({ onBack }: { onBack: () => void }) {
  return (
    <PracticeHistoryPage<RoundTheBoardHistoryEntry, HistoryPage>
      name="Round the Board"
      title="Round The Board History"
      fetchPage={fetchRoundTheBoardHistoryPage}
      isBest={(game, page) => game.totalDarts === page.bestTotalDarts}
      renderFigures={(game) => (
        <>
          <span className="text-lg font-semibold">{game.totalDarts} darts</span>
          <span className="w-20 text-right text-lg font-bold">{percentage(DOUBLES, game.totalDarts)}</span>
        </>
      )}
      renderDetail={(game) => (
        <>
          <p className="mb-4 text-center text-lg">
            <span className="font-bold">{game.totalDarts}</span> darts,{" "}
            <span className="font-bold">{percentage(DOUBLES, game.totalDarts)}</span> success rate
          </p>
          <RoundTheBoardDoubles completed={game.dartsPerDouble} />
        </>
      )}
      onBack={onBack}
    />
  );
}
