"use client";

import Bobs27Rounds from "@/components/bobs-27-rounds";
import PracticeHistoryPage from "@/components/practice-history-page";
import { formatScore, gradeOf } from "@/lib/bobs-27";
import { fetchBobs27HistoryPage } from "@/lib/bobs-27-requests";
import type { Bobs27HistoryEntry, Bobs27HistoryPage as HistoryPage } from "@/lib/types";

/**
 * The Bob's 27 history (spec: bobs-27): each game's score and grade, the personal best being the highest score (never a
 * bust, D13), and in a game's detail, every round.
 */
export default function Bobs27HistoryPage({ onBack }: { onBack: () => void }) {
  return (
    <PracticeHistoryPage<Bobs27HistoryEntry, HistoryPage>
      name="Bob's 27"
      title="Bob's 27 History"
      fetchPage={fetchBobs27HistoryPage}
      isBest={(game, page) => game.score === page.bestScore}
      renderFigures={(game) => (
        <>
          <span className="text-lg font-bold">{formatScore(game.score)}</span>
          <span className="w-24 text-right text-base font-semibold">{gradeOf(game.score)}</span>
        </>
      )}
      renderDetail={(game) => (
        <>
          <p className="mb-4 text-center text-lg">
            Scored <span className="font-bold">{formatScore(game.score)}</span>:{" "}
            <span className="font-bold">{gradeOf(game.score)}</span>
          </p>
          <Bobs27Rounds hits={game.hitsPerDouble} />
        </>
      )}
      onBack={onBack}
    />
  );
}
