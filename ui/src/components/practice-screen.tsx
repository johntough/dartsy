"use client";

import { useEffect, useState } from "react";
import { CircleDot, Crosshair, Flag, Target } from "lucide-react";
import Link from "next/link";
import { useApp } from "@/components/app-provider";
import Bobs27Game from "@/components/bobs-27-game";
import Bobs27Result from "@/components/bobs-27-result";
import CricketGame from "@/components/cricket-game";
import CricketResult from "@/components/cricket-result";
import CricketSetup from "@/components/cricket-setup";
import Finish121Game from "@/components/finish-121-game";
import Finish121Result from "@/components/finish-121-result";
import MenuTile from "@/components/menu-tile";
import RoundTheBoardGame from "@/components/round-the-board-game";
import RoundTheBoardResult from "@/components/round-the-board-result";
import TabScreen, { TaskScreen } from "@/components/tab-screen";
import { useHeadingFocus } from "@/hooks/use-heading-focus";
import { GUIDES } from "@/lib/guides";
import * as bobs27Rules from "@/lib/bobs-27";
import * as cricketRules from "@/lib/cricket";
import * as finish121Rules from "@/lib/finish-121";
import { isFinished } from "@/lib/round-the-board";

/** Practice, the second tab: each practice game, to start or resume. Their histories are under Stats. */
export default function PracticeScreen() {
  const { roundTheBoard, bobs27, finish121, cricket, open } = useApp();
  return (
    <TabScreen>
      <h1 className="sr-only">Practice</h1>
      <nav aria-label="Practice games" className="flex w-full max-w-2xl flex-col gap-3 p-4">
        <PracticeTile
          icon={Crosshair}
          name="Round The Board"
          detail="Hit every double from 1 to 20, in order."
          canResume={roundTheBoard.canResume}
          onOpen={() => {
            roundTheBoard.open();
            open("/practice/round-the-board");
          }}
        />
        <PracticeTile
          icon={Target}
          name="Bob's 27"
          detail="Three darts at each double. Miss all three and lose points."
          canResume={bobs27.canResume}
          onOpen={() => {
            bobs27.open();
            open("/practice/bobs-27");
          }}
        />
        <PracticeTile
          icon={Flag}
          name="121 Finish"
          detail="Nine darts to check out 121. Hit it and the target goes up."
          canResume={finish121.canResume}
          onOpen={() => {
            finish121.open();
            open("/practice/121-finish");
          }}
        />
        <PracticeTile
          icon={CircleDot}
          name="Cricket"
          detail="Close 20 to 15 and the bull before the bot does."
          canResume={cricket.canResume}
          onOpen={() => {
            // With no game to go back to, the screen starts with the set-up.
            if (cricket.canResume) cricket.open();
            open("/practice/cricket");
          }}
        />
        <Link href={GUIDES.practice.path} className="inline-flex min-h-11 items-center self-center px-2 underline underline-offset-4">
          How to play these games
        </Link>
      </nav>
    </TabScreen>
  );
}

interface PracticeTileProps {
  icon: typeof Crosshair;
  name: string;
  detail: string;
  /** Whether there's a game to go back to, rather than a new one to start. */
  canResume: boolean;
  onOpen: () => void;
}

function PracticeTile({ icon, name, detail, canResume, onOpen }: PracticeTileProps) {
  return (
    <MenuTile
      icon={icon}
      label={name}
      detail={detail}
      action={canResume ? "Resume" : "Start"}
      showAction={canResume}
      onClick={onOpen}
    />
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

/**
 * A Cricket game (/practice/cricket), full screen: the game to resume, or else the set-up (level and who throws first)
 * and then the game. Left as Round the Board is.
 */
export function CricketScreen() {
  return (
    <TaskScreen>
      <Cricket />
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
  useHeadingFocus(game !== null && isFinished(game));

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
  useHeadingFocus(game !== null && bobs27Rules.isFinished(game));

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
  useHeadingFocus(game !== null && finish121Rules.isFinished(game));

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

function Cricket() {
  const { game: match, cricket, back, swap } = useApp();
  const { game } = cricket;
  // Only as it opens: a game finished here shows its result, not the set-up.
  const [isSettingUp, setIsSettingUp] = useState(!cricket.canResume);
  useHeadingFocus(isSettingUp || game === null ? "setup" : cricketRules.isFinished(game) ? "result" : "game");

  if (isSettingUp || game === null) {
    return (
      <div className="flex min-h-[100dvh] w-full flex-col items-center bg-secondary">
        <CricketSetup
          initial={cricket.settings}
          onStart={(settings) => {
            cricket.start(settings);
            setIsSettingUp(false);
          }}
          onBack={() => back("/practice")}
        />
      </div>
    );
  }
  return (
    <div className="flex min-h-[100dvh] w-full flex-col items-center bg-secondary">
      {cricketRules.isFinished(game) ? (
        <CricketResult
          game={game}
          saveState={cricket.saveState}
          onRetry={cricket.retrySave}
          onPlayAgain={cricket.playAgain}
          onDone={() => {
            cricket.leave();
            back("/practice");
          }}
          onViewHistory={() => {
            cricket.leave();
            swap("/stats/cricket");
          }}
        />
      ) : (
        <CricketGame
          game={game}
          onEnterDart={cricket.enterDart}
          onBotVisit={cricket.addBotVisit}
          onUndo={cricket.undo}
          onEndGame={() => {
            cricket.endGame();
            back("/practice");
          }}
          onLogout={match.handleLogout}
        />
      )}
    </div>
  );
}
