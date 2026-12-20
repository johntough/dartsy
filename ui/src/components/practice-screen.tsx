"use client";

import { useEffect, useState } from "react";
import { Crosshair, Flag, Target } from "lucide-react";
import { useApp } from "@/components/app-provider";
import Bobs27Game from "@/components/bobs-27-game";
import Bobs27Result from "@/components/bobs-27-result";
import Finish121Game from "@/components/finish-121-game";
import Finish121Result from "@/components/finish-121-result";
import RoundTheBoardGame from "@/components/round-the-board-game";
import RoundTheBoardResult from "@/components/round-the-board-result";
import TabScreen, { TaskScreen } from "@/components/tab-screen";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import * as bobs27Rules from "@/lib/bobs-27";
import * as finish121Rules from "@/lib/finish-121";
import { isFinished } from "@/lib/round-the-board";

/** Practice, the second tab: each practice game, to start or resume. Their histories are under Stats. */
export default function PracticeScreen() {
  const { roundTheBoard, bobs27, finish121, open } = useApp();
  return (
    <TabScreen>
      <div className="flex w-full max-w-2xl flex-col gap-4 p-4">
        <PracticeCard
          icon={Crosshair}
          name="Round The Board"
          description="Every double from 1 to 20, in order: a hit moves you on to the next."
          canResume={roundTheBoard.canResume}
          onOpen={() => {
            roundTheBoard.open();
            open("/practice/round-the-board");
          }}
        />
        <PracticeCard
          icon={Target}
          name="Bob's 27"
          description="Start on 27, with three darts at each double, then the bullseye. Hits score, but miss with all three and you lose points."
          canResume={bobs27.canResume}
          onOpen={() => {
            bobs27.open();
            open("/practice/bobs-27");
          }}
        />
        <PracticeCard
          icon={Flag}
          name="121 Finish"
          description="Nine darts to check out 121. Each checkout moves the target up 1, and each miss down 1, but never below your base."
          canResume={finish121.canResume}
          onOpen={() => {
            finish121.open();
            open("/practice/121-finish");
          }}
        />
      </div>
    </TabScreen>
  );
}

interface PracticeCardProps {
  icon: typeof Crosshair;
  name: string;
  description: string;
  /** Whether there's a game to go back to, rather than a new one to start. */
  canResume: boolean;
  onOpen: () => void;
}

function PracticeCard({ icon: Icon, name, description, canResume, onOpen }: PracticeCardProps) {
  return (
    <Card className="shadow-lg">
      <CardHeader>
        <CardTitle className="flex items-center gap-3 text-2xl sm:text-3xl">
          <Icon className="h-8 w-8 text-primary" aria-hidden />
          <h2>{name}</h2>
        </CardTitle>
        <CardDescription className="text-base">{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Button onClick={onOpen} className="h-16 text-xl">
          {canResume ? "Resume" : "Start"} {name}
        </Button>
      </CardContent>
    </Card>
  );
}

/**
 * A Round the Board game (/practice/round-the-board), full screen. Practice and Play's resume card start or resume the
 * game before opening it; a refresh shows the stored game. Done and End Game go back to where it was opened from.
 * Opened with no game (a link, or a refresh after it ended), it's Practice.
 */
export function RoundTheBoardScreen() {
  return (
    <TaskScreen>
      <RoundTheBoard />
    </TaskScreen>
  );
}

/** A Bob's 27 game (/practice/bobs-27), full screen: opened and left as Round the Board is. */
export function Bobs27Screen() {
  return (
    <TaskScreen>
      <Bobs27 />
    </TaskScreen>
  );
}

/** A 121 Finish game (/practice/121-finish), full screen: opened and left as Round the Board is. */
export function Finish121Screen() {
  return (
    <TaskScreen>
      <Finish121 />
    </TaskScreen>
  );
}

/** A practice game as its screen needs it, from useApp. */
interface Practice {
  game: object | null;
  leave: () => void;
  endGame: () => void;
}

/** The ways out of a practice game's screen; and, when it was opened with no game, straight back to Practice. */
function usePracticeExits(practice: Practice, history: string) {
  const { swap, back } = useApp();
  // Only as it opens: a game ended here goes back instead.
  const [openedWithGame] = useState(practice.game !== null);

  useEffect(() => {
    if (!openedWithGame) swap("/practice");
  }, [openedWithGame, swap]);

  return {
    onDone: () => {
      practice.leave();
      back("/practice");
    },
    onViewHistory: () => {
      practice.leave();
      // In the game's place, as Done leaves it: Back from the history goes to where the game was opened from.
      swap(history);
    },
    onEndGame: () => {
      practice.endGame();
      back("/practice");
    },
  };
}

function RoundTheBoard() {
  const { game: match, roundTheBoard } = useApp();
  const { game } = roundTheBoard;
  const { onDone, onViewHistory, onEndGame } = usePracticeExits(roundTheBoard, "/stats/round-the-board");

  if (game === null) return null;
  return (
    <div className="flex min-h-[100dvh] w-full flex-col items-center bg-secondary">
      {isFinished(game) ? (
        <RoundTheBoardResult
          game={game}
          saveState={roundTheBoard.saveState}
          onRetry={roundTheBoard.retrySave}
          onPlayAgain={roundTheBoard.playAgain}
          onDone={onDone}
          onViewHistory={onViewHistory}
        />
      ) : (
        <RoundTheBoardGame
          game={game}
          onMiss={roundTheBoard.miss}
          onHit={roundTheBoard.hit}
          onUndo={roundTheBoard.undo}
          onEndGame={onEndGame}
          onLogout={match.handleLogout}
        />
      )}
    </div>
  );
}

function Bobs27() {
  const { game: match, bobs27 } = useApp();
  const { game } = bobs27;
  const { onDone, onViewHistory, onEndGame } = usePracticeExits(bobs27, "/stats/bobs-27");

  if (game === null) return null;
  return (
    <div className="flex min-h-[100dvh] w-full flex-col items-center bg-secondary">
      {bobs27Rules.isFinished(game) ? (
        <Bobs27Result
          game={game}
          saveState={bobs27.saveState}
          onRetry={bobs27.retrySave}
          onPlayAgain={bobs27.playAgain}
          onDone={onDone}
          onViewHistory={onViewHistory}
        />
      ) : (
        <Bobs27Game
          game={game}
          onEnterRound={bobs27.enterRound}
          onUndo={bobs27.undo}
          onEndGame={onEndGame}
          onLogout={match.handleLogout}
        />
      )}
    </div>
  );
}

function Finish121() {
  const { game: match, finish121 } = useApp();
  const { game } = finish121;
  const { onDone, onViewHistory, onEndGame } = usePracticeExits(finish121, "/stats/121-finish");

  if (game === null) return null;
  return (
    <div className="flex min-h-[100dvh] w-full flex-col items-center bg-secondary">
      {finish121Rules.isFinished(game) ? (
        <Finish121Result
          game={game}
          saveState={finish121.saveState}
          onRetry={finish121.retrySave}
          onPlayAgain={finish121.playAgain}
          onDone={onDone}
          onViewHistory={onViewHistory}
        />
      ) : (
        <Finish121Game
          game={game}
          onEnterAttempt={finish121.enterAttempt}
          onUndo={finish121.undo}
          onFinish={finish121.finish}
          onEndGame={onEndGame}
          onLogout={match.handleLogout}
        />
      )}
    </div>
  );
}
