"use client";

import type { ReactNode } from "react";
import CheckoutDartsDialog from "@/components/checkout-darts-dialog";
import DoublesMissedDialog from "@/components/doubles-missed-dialog";
import GameBoard from "@/components/game-board";
import MatchStats from "@/components/match-stats";
import MatchWinnerDialog from "@/components/match-winner-dialog";
import { useHeadingFocus } from "@/hooks/use-heading-focus";
import type { useScorer } from "@/hooks/use-scorer";

interface MatchScorerProps {
  scorer: Omit<ReturnType<typeof useScorer>, "start" | "discard">;
  /** To the right of the entered score: what else there is to do, or say, during the match. */
  menu: ReactNode;
  /** Leaves a match that's been won, from its stats. */
  onLeave: () => void;
  /** The button that does: "Back to Home" unless it says otherwise. */
  leaveLabel?: string;
  /** Under the winner's name, as the match is won. */
  winNote?: string;
  /** Under the stats. */
  statsNote?: ReactNode;
  /** Watched, not scored: see GameBoard. */
  readOnly?: boolean;
}

/** A match being scored, full screen, then its stats: Play mode's, or a tournament board's. Only once it has started. */
export default function MatchScorer({ scorer, menu, onLeave, leaveLabel, winNote, statsNote, readOnly = false }: MatchScorerProps) {
  const {
    scores,
    matchAverages,
    firstNineAverages,
    checkoutPercentages,
    legAverages,
    currentPlayer,
    inputValue,
    winner,
    matchWinner,
    player1Name,
    player2Name,
    legHistory,
    isCheckoutPending,
    checkoutScore,
    legStarter,
    showAverage,
    stats,
    isStatsVisible,
    toggleStatsScreen,
    isMatchWinnerDialogOpen,
    handleNumberPress,
    handleDelete,
    handleSubmit,
    editTarget,
    toggleEdit,
    handleCheckoutDartsSelected,
    cancelCheckout,
    isDoublesQuestionOpen,
    doublesMissedOptions,
    handleDoublesMissedSelected,
    cancelDoublesQuestion,
    acknowledgeMatchWin,
    isBotMatch,
    isBotTurn,
    canChooseFirstThrower,
    chooseFirstThrower,
  } = scorer;
  // There's always one once a match has started.
  const gameConfig = scorer.gameConfig!;
  useHeadingFocus(isStatsVisible);
  const heading = (
    <h1 className="sr-only">
      {player1Name} v {player2Name}
    </h1>
  );

  return (
    // A fixed full-screen height: the keypad stays put and only the score history scrolls.
    <div className="flex h-[100dvh] w-full flex-col items-center overflow-hidden bg-secondary">
      {isStatsVisible ? (
        <main className="flex min-h-0 w-full flex-1 flex-col items-center overflow-y-auto py-8">
          {heading}
          <MatchStats
            stats={stats}
            player1Name={player1Name}
            player2Name={player2Name}
            matchAverages={matchAverages}
            firstNineAverages={firstNineAverages}
            checkoutPercentages={checkoutPercentages}
            legsWon={gameConfig.legsWon}
            onBack={matchWinner ? onLeave : toggleStatsScreen}
            leaveLabel={leaveLabel}
            matchWinner={matchWinner}
          />
          {statsNote}
        </main>
      ) : (
        <main className="min-h-0 w-full flex-1">
          {heading}
          <GameBoard
            scores={scores}
            matchAverages={matchAverages}
            legAverages={legAverages}
            currentPlayer={currentPlayer}
            inputValue={inputValue}
            winner={winner}
            matchWinner={matchWinner}
            player1Name={player1Name}
            player2Name={player2Name}
            player1Location={gameConfig.player1Location}
            history={legHistory}
            legs={gameConfig.legs}
            legsWon={gameConfig.legsWon}
            legStarter={legStarter}
            showAverage={showAverage}
            handleNumberPress={handleNumberPress}
            handleDelete={handleDelete}
            handleSubmit={handleSubmit}
            editTarget={editTarget}
            toggleEdit={toggleEdit}
            isBotMatch={isBotMatch}
            isBotTurn={isBotTurn}
            onChooseFirstThrower={canChooseFirstThrower ? chooseFirstThrower : undefined}
            menu={menu}
            readOnly={readOnly}
          />
        </main>
      )}
      <CheckoutDartsDialog
        isOpen={isCheckoutPending}
        score={checkoutScore}
        onDartsSelected={handleCheckoutDartsSelected}
        onCancel={cancelCheckout}
      />
      <DoublesMissedDialog
        isOpen={isDoublesQuestionOpen}
        options={doublesMissedOptions}
        onSelected={handleDoublesMissedSelected}
        onCancel={cancelDoublesQuestion}
      />
      <MatchWinnerDialog
        isOpen={isMatchWinnerDialogOpen}
        winnerName={matchWinner === "player1" ? player1Name : player2Name}
        note={winNote}
        onViewStats={acknowledgeMatchWin}
      />
    </div>
  );
}
