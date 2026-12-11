
"use client";

import { useState } from "react";
import GameBoard from "@/components/game-board";
import Header from "@/components/header";
import MatchMenu from "@/components/match-menu";
import { useSignedInUser } from "@/hooks/use-signed-in-user";
import { GameSetupWizard } from "@/components/game-setup-wizard";
import { useGame } from "@/hooks/use-game";
import CheckoutDartsDialog from "@/components/checkout-darts-dialog";
import DoublesMissedDialog from "@/components/doubles-missed-dialog";
import { Button } from "@/components/ui/button";
import { LogIn } from "lucide-react";
import MatchStats from "@/components/match-stats";
import type { GameConfig, PlayerProfile } from "@/hooks/use-game";
import MatchWinnerDialog from "@/components/match-winner-dialog";
import ProfilePage from "@/components/profile-page";
import LifetimeStatsPage from "@/components/lifetime-stats-page";
import GameHistoryPage from "@/components/game-history-page";
import HistoryMenu from "@/components/history-menu";
import RoundTheBoardHistoryPage from "@/components/round-the-board-history-page";
import RoundTheBoardGame from "@/components/round-the-board-game";
import RoundTheBoardResult from "@/components/round-the-board-result";
import { useRoundTheBoard } from "@/hooks/use-round-the-board";
import { isFinished } from "@/lib/round-the-board";

/** The header's History: its choice of histories, or one of them. Each loads its games afresh when it opens. */
type HistoryScreen = "menu" | "game" | "roundTheBoard" | null;

export default function Home() {
  const [isSettingUp, setIsSettingUp] = useState(false);
  const [historyScreen, setHistoryScreen] = useState<HistoryScreen>(null);
  const showHistory = () => setHistoryScreen("menu");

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
    isCheckoutPending,
    checkoutScore,
    legStarter,
    showAverage,
    isLoggedIn,
    setIsLoggedIn,
    profile,
    setProfile,
    handleSaveProfile,
    stats,
    isStatsVisible,
    toggleStatsScreen,
    isMatchWinnerDialogOpen,
    isProfilePageVisible,
    toggleProfilePage,
    handleLogin,
    handleLogout,
    handleSetupComplete,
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
    isLifetimeStatsVisible,
    lifetimeStats,
    toggleLifetimeStats,
    isBotMatch,
    isBotTurn,
    canChooseFirstThrower,
    chooseFirstThrower,
  } = useGame();

  // Here rather than in the header, which isn't shown during a match.
  useSignedInUser(setIsLoggedIn, setProfile);

  const roundTheBoard = useRoundTheBoard(isLoggedIn ? profile.idpSubject : "");

  const handleStartSetup = () => {
    setIsSettingUp(true);
  };

  const handleCancelSetup = () => {
    setIsSettingUp(false);
  }

  // The wizard stays open until the match has been created, so a failure leaves the user where they can retry.
  const handleGameSetupComplete = async (config: Omit<GameConfig, 'legsWon' | 'player1Location'>) => {
    if (await handleSetupComplete(config)) {
      setIsSettingUp(false);
    }
  };

  const handleNewMatch = () => {
    startNewMatch();
    setIsSettingUp(false);
  }
  
  const handleProfileSave = (saved: PlayerProfile) => {
    handleSaveProfile(saved);
    toggleProfilePage();
  };

  if (!isLoggedIn) {
    return (
      <div className="flex min-h-screen w-full flex-col items-center bg-secondary">
        <Header
          isLoggedIn={isLoggedIn}
          profile={profile}
          onLogin={handleLogin}
          onLogout={handleLogout}
          onToggleProfile={toggleProfilePage}
          onToggleLifetimeStats={toggleLifetimeStats}
          onShowHistory={showHistory}
        />
        <main className="flex flex-grow flex-col items-center justify-center text-center p-4">
          <div className="space-y-4">
            <img
                src="/images/dart.png"
                alt="Descriptive alt text"
                className="h-24 w-24 mx-auto"
            />
            <h1 className="text-4xl font-bold">Welcome to Dartsy</h1>
            <p className="text-xl text-muted-foreground max-w-md mx-auto">
              Please log in to start playing.
            </p>
            <Button size="lg" onClick={handleLogin} className="h-14 px-8 text-lg">
              <LogIn className="mr-2 h-5 w-5"/>
              Login
            </Button>
          </div>
        </main>
      </div>
    );
  }
  
  if (isProfilePageVisible) {
    return (
      <ProfilePage 
        profile={profile}
        setProfile={setProfile}
        onSave={handleProfileSave}
        onCancel={toggleProfilePage}
      />
    );
  }
  
  if (isLifetimeStatsVisible) {
    return (
      <LifetimeStatsPage
        stats={lifetimeStats}
        onBack={toggleLifetimeStats}
      />
    );
  }

  if (historyScreen === "menu") {
    return (
      <HistoryMenu
        onRoundTheBoardHistory={() => setHistoryScreen("roundTheBoard")}
        onGameHistory={() => setHistoryScreen("game")}
        onBack={() => setHistoryScreen(null)}
      />
    );
  }

  if (historyScreen === "game") {
    return <GameHistoryPage playerLocation={profile.location} onBack={showHistory} />;
  }

  if (historyScreen === "roundTheBoard") {
    return <RoundTheBoardHistoryPage onBack={showHistory} />;
  }

  // Only opened from the home screen, so never while a match is on.
  if (roundTheBoard.isActive && roundTheBoard.game) {
    const game = roundTheBoard.game;
    return (
      <div className="flex min-h-[100dvh] w-full flex-col items-center bg-secondary">
        {isFinished(game) ? (
          <RoundTheBoardResult
            game={game}
            saveState={roundTheBoard.saveState}
            onRetry={roundTheBoard.retrySave}
            onPlayAgain={roundTheBoard.playAgain}
            onHome={roundTheBoard.leave}
          />
        ) : (
          <RoundTheBoardGame
            game={game}
            onMiss={roundTheBoard.miss}
            onHit={roundTheBoard.hit}
            onUndo={roundTheBoard.undo}
            onEndGame={roundTheBoard.endGame}
            onLogout={handleLogout}
          />
        )}
      </div>
    );
  }

  if (isGameStarted && gameConfig) {
    let screenToRender: React.ReactNode;

    if (isStatsVisible) {
      screenToRender = (
          <main className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto py-8 w-full">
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
                onBack={matchWinner ? handleNewMatch : toggleStatsScreen}
                matchWinner={matchWinner}
            />
          </main>
      );
    } else {
      screenToRender = (
          <main className="min-h-0 flex-1 w-full">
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
                    onResetGame={handleNewMatch}
                    onLogout={handleLogout}
                  />
                }
            />
          </main>
      );
    }
    // No header during a match (its actions are in the match menu), and a fixed full-screen height: the keypad stays
    // put and only the score history scrolls.
    return (
      <div className="flex h-[100dvh] w-full flex-col items-center overflow-hidden bg-secondary">
        {screenToRender}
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

  if (isSettingUp) {
    return <GameSetupWizard 
      onSetupComplete={handleGameSetupComplete} 
      onCancel={handleCancelSetup} 
      playerProfile={profile} 
    />;
  }

  return (
    <div className="flex min-h-screen w-full flex-col items-center bg-secondary">
      <Header
        isLoggedIn={isLoggedIn}
        profile={profile}
        onLogin={handleLogin}
        onLogout={handleLogout}
        onToggleProfile={toggleProfilePage}
        onToggleLifetimeStats={toggleLifetimeStats}
        onShowHistory={showHistory}
      />
      <main className="flex flex-grow flex-col items-center justify-center text-center p-4">
            <div className="space-y-4">
              <img
                  src="/images/dart.png"
                  alt="Descriptive alt text"
                  className="h-24 w-24 mx-auto"
              />
              <h1 className="text-4xl font-bold">Welcome to Dartsy</h1>
              <p className="text-xl text-muted-foreground max-w-md mx-auto">
                The ultimate darts scoring app.
              </p>
              <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Button size="lg" onClick={handleStartSetup} disabled={!isLoggedIn} className="h-14 w-64 px-8 text-lg">
                  Play N01
                </Button>
                <Button size="lg" onClick={roundTheBoard.open} disabled={!isLoggedIn} className="h-14 w-64 px-8 text-lg">
                  {roundTheBoard.canResume ? "Resume Round The Board" : "Round The Board"}
                </Button>
              </div>
            </div>
      </main>
    </div>
  );
}
