"use client";

import type { ReactNode } from "react";
import type { GameAverages, LegHistory, Player } from "@/hooks/use-scorer";
import BotThrow from "./bot-throw";
import Numpad from "@/components/numpad";
import ScoreAnnouncement from "./score-announcement";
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
  /** A visit being corrected, and how to start or stop correcting one (by tapping it in the history). */
  editTarget: { player: Player; row: number } | null;
  toggleEdit: (player: Player, row: number) => void;
  /** Shown to the right of the entered score: the match menu. */
  menu?: ReactNode;
  /** Player 2 is a bot; it's throwing now. */
  isBotMatch?: boolean;
  isBotTurn?: boolean;
  /** Given until the match begins: makes a player throw first (see Scoreboard). */
  onChooseFirstThrower?: (player: Player) => void;
  /**
   * Watched, not scored (spec: tournament-live-viewing, D13): no keypad, entered score or bot, and the history can't be
   * tapped. `menu` is then a bar across the top, and the scoreboard and history take the whole width.
   */
  readOnly?: boolean;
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
  editTarget,
  toggleEdit,
  menu,
  isBotMatch = false,
  isBotTurn = false,
  onChooseFirstThrower,
  readOnly = false,
}: GameBoardProps) {
  const isDisabled = !!winner || !!matchWinner || isBotTurn;
  const names = { player1: player1Name, player2: player2Name };
  const spoken = (
    <ScoreAnnouncement
      names={names}
      scores={scores}
      history={history}
      legsWon={legsWon}
      currentPlayer={currentPlayer}
      isOver={matchWinner !== null}
    />
  );

  if (readOnly) {
    return (
      <div className="mx-auto flex h-full w-full max-w-4xl flex-col gap-2 p-2 sm:gap-3 sm:p-4">
        <div className="flex h-12 shrink-0 items-center gap-2">{menu}</div>
        {spoken}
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
            <ScoreHistory names={names} history={history} inputValue="" currentPlayer={isDisabled ? null : currentPlayer} editing={null} />
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-2 p-2 sm:gap-3 sm:p-4 landscape:grid landscape:grid-cols-[minmax(0,1fr)_minmax(16rem,24rem)] landscape:grid-rows-[minmax(0,1fr)] landscape:lg:gap-6">
      {spoken}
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
          player2IsBot={isBotMatch}
          player2IsThrowing={isBotTurn}
          onChooseFirstThrower={onChooseFirstThrower}
        />
        <div className="min-h-0 flex-1">
          <ScoreHistory
            names={names}
            history={history}
            inputValue={inputValue}
            currentPlayer={isDisabled ? null : currentPlayer}
            editing={editTarget}
            onEditVisit={isDisabled ? undefined : toggleEdit}
            lockedPlayer={isBotMatch ? "player2" : undefined}
            throwingPlayer={isBotTurn ? "player2" : null}
          />
        </div>
      </section>

      <section className="flex shrink-0 flex-col gap-2 landscape:min-h-0 landscape:justify-end" aria-label="Score entry">
        <div className="flex h-12 shrink-0 items-center justify-end gap-2">
          {isBotMatch && <BotThrow isThrowing={isBotTurn} />}
          {menu}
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
