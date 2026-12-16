"use client";

import { useEffect, useState } from "react";
import { Crosshair } from "lucide-react";
import { useApp } from "@/components/app-provider";
import RoundTheBoardGame from "@/components/round-the-board-game";
import RoundTheBoardResult from "@/components/round-the-board-result";
import TabScreen, { TaskScreen } from "@/components/tab-screen";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isFinished } from "@/lib/round-the-board";

/** Practice, the second tab: Round the Board, to start or resume. Its history is under Stats. */
export default function PracticeScreen() {
  const { roundTheBoard, open } = useApp();
  return (
    <TabScreen>
      <div className="w-full max-w-2xl p-4">
        <Card className="shadow-lg">
          <CardHeader>
            <CardTitle className="flex items-center gap-3 text-2xl sm:text-3xl">
              <Crosshair className="h-8 w-8 text-primary" aria-hidden />
              <h2>Round The Board</h2>
            </CardTitle>
            <CardDescription className="text-base">
              Every double from 1 to 20, in order: a hit moves you on to the next.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Button
              onClick={() => {
                roundTheBoard.open();
                open("/practice/round-the-board");
              }}
              className="h-16 text-xl"
            >
              {roundTheBoard.canResume ? "Resume Round The Board" : "Start Round The Board"}
            </Button>
          </CardContent>
        </Card>
      </div>
    </TabScreen>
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

function RoundTheBoard() {
  const { game: match, roundTheBoard, swap, back } = useApp();
  const { game } = roundTheBoard;
  // Only as it opens: a game ended here goes back instead.
  const [openedWithGame] = useState(game !== null);

  useEffect(() => {
    if (!openedWithGame) swap("/practice");
  }, [openedWithGame, swap]);

  if (game === null) return null;
  const done = () => {
    roundTheBoard.leave();
    back("/practice");
  };
  return (
    <div className="flex min-h-[100dvh] w-full flex-col items-center bg-secondary">
      {isFinished(game) ? (
        <RoundTheBoardResult
          game={game}
          saveState={roundTheBoard.saveState}
          onRetry={roundTheBoard.retrySave}
          onPlayAgain={roundTheBoard.playAgain}
          onDone={done}
          onViewHistory={() => {
            roundTheBoard.leave();
            // In the game's place, as Done leaves it: Back from the history goes to where the game was opened from.
            swap("/stats/round-the-board");
          }}
        />
      ) : (
        <RoundTheBoardGame
          game={game}
          onMiss={roundTheBoard.miss}
          onHit={roundTheBoard.hit}
          onUndo={roundTheBoard.undo}
          onEndGame={() => {
            roundTheBoard.endGame();
            back("/practice");
          }}
          onLogout={match.handleLogout}
        />
      )}
    </div>
  );
}
