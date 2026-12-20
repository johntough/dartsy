"use client";

import Finish121Attempts from "@/components/finish-121-attempts";
import PracticeHistoryPage from "@/components/practice-history-page";
import { formatAttempts } from "@/lib/finish-121";
import { fetchFinish121HistoryPage } from "@/lib/finish-121-requests";
import type { Finish121HistoryEntry, Finish121HistoryPage as HistoryPage } from "@/lib/types";

/**
 * The 121 Finish history (spec: 121-finish): each game's highest checkout and the attempts it took, the personal best
 * being the highest, then the fewest attempts (D12), and in a game's detail, every attempt.
 */
export default function Finish121HistoryPage({ onBack }: { onBack: () => void }) {
  return (
    <PracticeHistoryPage<Finish121HistoryEntry, HistoryPage>
      name="121 Finish"
      title="121 Finish History"
      fetchPage={fetchFinish121HistoryPage}
      isBest={(game, { best }) =>
        best !== null && game.highestCheckout === best.checkout && game.attemptsToHighest === best.attempts
      }
      renderFigures={(game) =>
        game.highestCheckout === null || game.attemptsToHighest === null ? (
          <span className="col-span-2 text-right text-base">No checkout</span>
        ) : (
          <>
            <span className="text-lg font-bold">{game.highestCheckout}</span>
            <span className="w-28 text-right text-base font-semibold">{formatAttempts(game.attemptsToHighest)}</span>
          </>
        )
      }
      renderDetail={(game) => (
        <>
          <p className="mb-4 text-center text-lg">
            {game.highestCheckout === null || game.attemptsToHighest === null ? (
              "No checkout"
            ) : (
              <>
                Highest checkout <span className="font-bold">{game.highestCheckout}</span>, in{" "}
                <span className="font-bold">{formatAttempts(game.attemptsToHighest)}</span>
              </>
            )}
          </p>
          <Finish121Attempts attempts={game.attempts} />
        </>
      )}
      onBack={onBack}
    />
  );
}
