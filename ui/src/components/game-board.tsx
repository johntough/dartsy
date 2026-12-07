
"use client";

import type { GameAverages, LegHistory, Player } from "@/hooks/use-game";
import Numpad from "@/components/numpad";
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
}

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
}: GameBoardProps) {
  const isDisabled = !!winner || !!matchWinner;

  return (
    <div className="grid w-full max-w-6xl grid-cols-1 gap-8 px-4 md:grid-cols-3 md:px-6">
      <div className="md:col-span-2">
        <ScoreHistory
          history={history}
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
      </div>

      <div className="flex flex-col gap-8 md:col-span-1">
        <div className="w-full max-w-xs mx-auto">
          <Numpad
            currentValue={inputValue}
            onNumberPress={handleNumberPress}
            onDelete={handleDelete}
            onSubmit={handleSubmit}
            disabled={isDisabled}
          />
        </div>
      </div>
    </div>
  );
}
