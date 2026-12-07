"use client";

import { useEffect, useRef } from "react";
import type { LegHistory } from "@/hooks/use-game";

interface ScoreHistoryProps {
  history: LegHistory;
}

/**
 * This leg's visits, one row per round: player 1's score, darts thrown so far, player 2's score. A bust shows as "-".
 * Keeps the newest round in view.
 */
export default function ScoreHistory({ history }: ScoreHistoryProps) {
  const { player1, player2 } = history;
  const rounds = Math.max(player1.length, player2.length);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [rounds, player1.length, player2.length]);

  const show = (roundScore: number | undefined) =>
    roundScore === undefined ? "" : roundScore > 0 ? roundScore : "-";

  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <table className="w-full table-fixed text-center tabular-nums">
        <caption className="sr-only">Scores this leg</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Player 1</th>
            <th scope="col">Darts</th>
            <th scope="col">Player 2</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rounds }, (_, i) => (
            <tr key={i}>
              <td className="py-0.5 text-3xl font-bold sm:text-4xl">{show(player1[i]?.roundScore)}</td>
              <td className="w-16 py-0.5 text-lg text-muted-foreground">{(i + 1) * 3}</td>
              <td className="py-0.5 text-3xl font-bold sm:text-4xl">{show(player2[i]?.roundScore)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div ref={endRef} />
    </div>
  );
}
