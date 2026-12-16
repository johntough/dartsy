"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useApp } from "@/components/app-provider";
import CheckoutDartsDialog from "@/components/checkout-darts-dialog";
import DoublesMissedDialog from "@/components/doubles-missed-dialog";
import GameBoard from "@/components/game-board";
import MatchMenu from "@/components/match-menu";
import MatchStats from "@/components/match-stats";
import MatchWinnerDialog from "@/components/match-winner-dialog";
import { TaskScreen } from "@/components/tab-screen";

/**
 * The match (/match), full screen: no header or bar, its actions in its menu. On a refresh it waits for the stored
 * match to be restored. Ending or leaving a won match goes back to where it was opened from; opened with no match to
 * restore (a link, or a refresh after it ended), it's Play.
 */
export default function MatchScreen() {
  return (
    <TaskScreen>
      <Match />
    </TaskScreen>
  );
}

function Match() {
  const { game, swap, back } = useApp();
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
    gameConfig,
    isGameStarted,
    isRestoring,
    isCheckoutPending,
    checkoutScore,
    legStarter,
    showAverage,
    stats,
    isStatsVisible,
    toggleStatsScreen,
    isMatchWinnerDialogOpen,
    handleLogout,
    handleNumberPress,
    handleDelete,
    handleSubmit,
    editTarget,
    toggleEdit,
    startNewMatch,
    handleCheckoutDartsSelected,
    cancelCheckout,
    isDoublesQuestionOpen,
    doublesMissedOptions,
    handleDoublesMissedSelected,
    cancelDoublesQuestion,
    acknowledgeMatchWin,
    toggleShowAverage,
    isBotMatch,
    isBotTurn,
    canChooseFirstThrower,
    chooseFirstThrower,
  } = game;
  const hasMatch = isGameStarted && gameConfig !== null;
  const [hadMatch, setHadMatch] = useState(hasMatch);
  if (hasMatch && !hadMatch) setHadMatch(true);

  // Nothing to show or restore: Play, in this screen's place, so Back doesn't return to it.
  useEffect(() => {
    if (!hasMatch && !hadMatch && !isRestoring) swap("/");
  }, [hasMatch, hadMatch, isRestoring, swap]);

  const leave = () => {
    startNewMatch();
    back("/");
  };

  // Just ended, while going back.
  if (!hasMatch && hadMatch) return null;
  if (!hasMatch) {
    return (
      <div className="flex min-h-[100dvh] w-full items-center justify-center bg-secondary" role="status" aria-label="Loading the match">
        <Loader2 className="h-10 w-10 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    // A fixed full-screen height: the keypad stays put and only the score history scrolls.
    <div className="flex h-[100dvh] w-full flex-col items-center overflow-hidden bg-secondary">
      {isStatsVisible ? (
        <main className="flex min-h-0 w-full flex-1 flex-col items-center overflow-y-auto py-8">
          <MatchStats
            stats={stats}
            player1Name={player1Name}
            player2Name={player2Name}
            player1Location={gameConfig.player1Location}
            player2IsBot={isBotMatch}
            matchAverages={matchAverages}
            firstNineAverages={firstNineAverages}
            checkoutPercentages={checkoutPercentages}
            legsWon={gameConfig.legsWon}
            onBack={matchWinner ? leave : toggleStatsScreen}
            matchWinner={matchWinner}
          />
        </main>
      ) : (
        <main className="min-h-0 w-full flex-1">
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
            menu={
              <MatchMenu
                showAverage={showAverage}
                onToggleAverage={toggleShowAverage}
                onShowMatchStats={toggleStatsScreen}
                onResetGame={leave}
                onLogout={handleLogout}
              />
            }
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
        onViewStats={acknowledgeMatchWin}
      />
    </div>
  );
}
