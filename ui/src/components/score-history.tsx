"use client";

import { useEffect, useRef } from "react";
import type { LegHistory, Player } from "@/hooks/use-scorer";

interface ScoreHistoryProps {
  history: LegHistory;
  /** The score being typed. */
  inputValue: string;
  /** Whose next visit is being entered; null when no score can be entered (the match is over). */
  currentPlayer: Player | null;
  /** A visit being corrected; while set, the typed score goes there instead of into the next visit. */
  editing: { player: Player; row: number } | null;
  /** Tapping a recorded visit edits it (tapping it again stops). Without it, visits can't be tapped. */
  onEditVisit?: (player: Player, row: number) => void;
  /** A player whose visits can't be corrected (a bot's). */
  lockedPlayer?: Player;
  /** A player throwing now (a bot): their next row shows that a visit is on its way. */
  throwingPlayer?: Player | null;
}

const PLAYER_LABEL: Record<Player, string> = { player1: "Player 1", player2: "Player 2" };

/**
 * This leg's visits, one row per round: player 1's score, darts thrown so far, player 2's score. A bust shows as "-".
 * The score being typed shows in place, in a blue box (yellow in dark mode): in the thrower's next row, or in the visit being corrected.
 * Keeps the newest round in view.
 */
export default function ScoreHistory({
  history,
  inputValue,
  currentPlayer,
  editing,
  onEditVisit,
  lockedPlayer,
  throwingPlayer,
}: ScoreHistoryProps) {
  const { player1, player2 } = history;
  const nextRow = currentPlayer && !editing ? history[currentPlayer].length : -1;
  const throwingRow = throwingPlayer ? history[throwingPlayer].length : -1;
  const rounds = Math.max(player1.length, player2.length, nextRow + 1, throwingRow + 1);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [rounds, player1.length, player2.length]);

  const show = (roundScore: number) => (roundScore > 0 ? roundScore : "-");
  const text = "text-3xl font-bold sm:text-4xl";

  // The box the keypad types into. `was` is the score being corrected, shown faintly until a new one is typed.
  const entryBox = (label: string, was?: number) => (
    <output
      className={`mx-auto flex h-[1.25em] w-fit min-w-[3.5ch] items-center justify-center rounded-md bg-blue-600/10 px-1 text-blue-700 ring-2 ring-blue-600 dark:bg-yellow-400/10 dark:text-yellow-300 dark:ring-yellow-400 ${text}`}
      aria-live="polite"
      aria-label={label}
    >
      {inputValue || (was !== undefined && <span className="opacity-30">{show(was)}</span>)}
      <span className="ml-0.5 h-[0.8em] w-0.5 animate-pulse bg-blue-600 dark:bg-yellow-400" aria-hidden />
    </output>
  );

  const cell = (player: Player, row: number) => {
    const visit = history[player][row];
    const darts = (row + 1) * 3;

    if (editing?.player === player && editing.row === row) {
      return (
        <td className="py-0.5">
          <button
            type="button"
            className="w-full"
            onClick={() => onEditVisit?.(player, row)}
            aria-label={`Stop correcting ${PLAYER_LABEL[player]}'s score at ${darts} darts`}
          >
            {entryBox(`Corrected score for ${PLAYER_LABEL[player]} at ${darts} darts`, visit?.roundScore)}
          </button>
        </td>
      );
    }
    if (row === nextRow && player === currentPlayer) {
      return <td className="py-0.5">{entryBox("Score entered")}</td>;
    }
    if (row === throwingRow && player === throwingPlayer) {
      return (
        <td className={`py-0.5 ${text} animate-pulse text-muted-foreground`} aria-label="Throwing">
          …
        </td>
      );
    }
    if (!visit) return <td className="py-0.5" />;
    if (!onEditVisit || player === lockedPlayer) return <td className={`py-0.5 ${text}`}>{show(visit.roundScore)}</td>;
    return (
      <td className="py-0.5">
        <button
          type="button"
          className={`w-full rounded-md ${text} active:bg-blue-600/10 dark:active:bg-yellow-400/10`}
          onClick={() => onEditVisit(player, row)}
          aria-label={`Correct ${PLAYER_LABEL[player]}'s score of ${visit.roundScore} at ${darts} darts`}
        >
          {show(visit.roundScore)}
        </button>
      </td>
    );
  };

  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <table className="w-full table-fixed text-center tabular-nums">
        <caption className="sr-only">Scores this leg. Select a score to correct it.</caption>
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
              {cell("player1", i)}
              <td className="w-16 py-0.5 text-lg text-muted-foreground">{(i + 1) * 3}</td>
              {cell("player2", i)}
            </tr>
          ))}
        </tbody>
      </table>
      <div ref={endRef} />
    </div>
  );
}
