"use client";

import type { ReactNode } from "react";
import type { GameAverages, LegHistory, Player } from "@/hooks/use-game";
import Numpad from "@/components/numpad";
import Scoreboard from "./scoreboard";
import ScoreHistory from "./score-history";

interface GameBoardProps {
  scores: { player1: number; player2: number };
  matchAverages: GameAverages;
  legAverages: GameAverages;
  currentPlayer: Player;
  inputValue: string;
  winner: Player | null;
  matchWinner: Player | null;
  player1Name: string;
  player2Name: string;
  player1Location: string;
  history: LegHistory;
  legs: number;
  legsWon: { player1: number; player2: number };
  legStarter: Player;
  showAverage: boolean;
  handleNumberPress: (num: string) => void;
  handleDelete: () => void;
  handleSubmit: () => void;
  /** Shown to the right of the entered score: the match menu. */
  menu?: ReactNode;
}

/**
 * Fills the height it's given without scrolling the page: only the score history scrolls. Portrait stacks scoreboard,
 * history and keypad; landscape (tablets on their side, phones on their side, desktops) puts the keypad on the right.
 */
export default function GameBoard({
  scores,
  matchAverages,
  legAverages,
  currentPlayer,
  inputValue,
  winner,
  matchWinner,
  player1Name,
  player2Name,
  player1Location,
  history,
  legs,
  legsWon,
  legStarter,
  showAverage,
  handleNumberPress,
  handleDelete,
  handleSubmit,
  menu,
}: GameBoardProps) {
  const isDisabled = !!winner || !!matchWinner;

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-2 p-2 sm:gap-3 sm:p-4 landscape:grid landscape:grid-cols-[minmax(0,1fr)_minmax(16rem,24rem)] landscape:grid-rows-[minmax(0,1fr)] landscape:lg:gap-6">
      <section className="flex min-h-0 flex-1 flex-col gap-2 sm:gap-3" aria-label="Scores">
        <Scoreboard
          player1Name={player1Name}
          player2Name={player2Name}
          player1Location={player1Location}
          scores={scores}
          matchAverages={matchAverages}
          legAverages={legAverages}
          currentPlayer={currentPlayer}
          winner={winner}
          legs={legs}
          legsWon={legsWon}
          legStarter={legStarter}
          showAverage={showAverage}
        />
        <div className="min-h-0 flex-1">
          <ScoreHistory history={history} />
        </div>
      </section>

      <section className="flex shrink-0 flex-col gap-2 landscape:min-h-0 landscape:justify-end" aria-label="Score entry">
        <div className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center">
          <span />
          <output
            className="min-w-[4ch] text-center text-4xl font-bold tabular-nums"
            aria-live="polite"
            aria-label="Score entered"
          >
            {inputValue || <span className="text-muted-foreground/50">0</span>}
          </output>
          <div className="justify-self-end">{menu}</div>
        </div>
        <Numpad
          currentValue={inputValue}
          onNumberPress={handleNumberPress}
          onDelete={handleDelete}
          onSubmit={handleSubmit}
          disabled={isDisabled}
          className="h-[clamp(14rem,38dvh,22rem)] landscape:h-auto landscape:max-h-[28rem] landscape:min-h-0 landscape:flex-1"
        />
      </section>
    </div>
  );
}
