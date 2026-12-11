"use client";

import { useState } from "react";
import { ArrowLeft, ListOrdered, LogOut, Menu, RotateCcw, Undo2 } from "lucide-react";
import Dartboard from "@/components/dartboard";
import RoundTheBoardDoubles from "@/components/round-the-board-doubles";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DOUBLES,
  MAX_DARTS_PER_DOUBLE,
  canMiss,
  canUndo,
  percentage,
  targetDouble,
  totalDarts,
  type RoundTheBoardGame as Game,
} from "@/lib/round-the-board";

interface RoundTheBoardGameProps {
  game: Game;
  onMiss: () => void;
  onHit: () => void;
  onUndo: () => void;
  onEndGame: () => void;
  onLogout: () => void;
}

type Confirm = "end" | "logout" | null;

const CONFIRM_TEXT = {
  end: {
    title: "End the game?",
    description: "This game won't be saved. You'll go back to the start screen.",
    action: "End game",
  },
  logout: {
    title: "Log out?",
    description: "Your game is kept on this device, to carry on when you log back in.",
    action: "Log out",
  },
} as const;

/**
 * Round the Board in play (spec: round-the-board, D14, D15): the board with the target double lit, the darts so far,
 * and a button for each dart, Miss or Hit, with Undo for a mistap. As in a match, there's no header: the game's
 * history so far, End Game and Logout are in the menu, and the last two ask first.
 */
export default function RoundTheBoardGame({ game, onMiss, onHit, onUndo, onEndGame, onLogout }: RoundTheBoardGameProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [isHistoryVisible, setIsHistoryVisible] = useState(false);
  const target = targetDouble(game);
  const atLimit = target !== null && !canMiss(game);

  if (isHistoryVisible) {
    return <GameSoFar game={game} onBack={() => setIsHistoryVisible(false)} />;
  }

  const showHistory = () => {
    setMenuOpen(false);
    setIsHistoryVisible(true);
  };

  const ask = (which: Exclude<Confirm, null>) => () => {
    setMenuOpen(false);
    setConfirm(which);
  };
  const item = "h-14 w-full justify-start gap-3 px-4 text-lg [&_svg]:size-5";

  return (
    <main className="flex h-[100dvh] w-full max-w-xl flex-col gap-3 overflow-hidden p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Round The Board</h1>
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger asChild>
            <Button variant="outline" className="h-10 px-4 text-base [&_svg]:size-5">
              <Menu />
              Menu
            </Button>
          </SheetTrigger>
          <SheetContent side="right" className="flex w-72 flex-col gap-2 p-4 pt-12 sm:max-w-xs">
            <SheetHeader className="sr-only">
              <SheetTitle>Round the Board menu</SheetTitle>
              <SheetDescription>The game so far, and leaving the game.</SheetDescription>
            </SheetHeader>
            <Button variant="ghost" className={item} onClick={showHistory}>
              <ListOrdered />
              Game History
            </Button>
            <div className="mt-auto flex flex-col gap-2 border-t pt-2">
              <Button variant="ghost" className={item} onClick={ask("end")}>
                <RotateCcw />
                End Game
              </Button>
              <Button variant="ghost" className={item} onClick={ask("logout")}>
                <LogOut />
                Logout
              </Button>
            </div>
          </SheetContent>
        </Sheet>
      </div>

      <div className="text-center">
        {/* Announced as the target moves on, for screen readers. */}
        <p className="text-3xl font-bold" aria-live="polite">
          Double {target}
        </p>
        <dl className="mt-1 flex justify-center gap-6 text-muted-foreground">
          <div className="flex gap-1">
            <dt>Darts:</dt>
            <dd className="font-semibold text-foreground">{totalDarts(game)}</dd>
          </div>
          <div className="flex gap-1">
            <dt>At this double:</dt>
            <dd className="font-semibold text-foreground">{game.current}</dd>
          </div>
          <div className="flex gap-1">
            <dt>Hit:</dt>
            <dd className="font-semibold text-foreground">
              {game.completed.length}/{DOUBLES}
            </dd>
          </div>
        </dl>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center">
        <Dartboard target={target} doublesHit={game.completed.length} className="h-full max-h-full w-full max-w-full" />
      </div>

      {atLimit && (
        <p className="text-center text-sm text-muted-foreground" role="status">
          That&apos;s {MAX_DARTS_PER_DOUBLE - 1} misses at this double: the next dart has to be the hit.
        </p>
      )}

      <div className="flex flex-col gap-2">
        <Button variant="outline" className="h-11 self-center px-6 text-base" onClick={onUndo} disabled={!canUndo(game)}>
          <Undo2 />
          Undo
        </Button>
        <div className="grid grid-cols-2 gap-3">
          <Button
            className="h-20 bg-red-600 text-2xl font-bold text-white hover:bg-red-700"
            onClick={onMiss}
            disabled={!canMiss(game)}
          >
            Miss
          </Button>
          <Button className="h-20 bg-emerald-600 text-2xl font-bold text-white hover:bg-emerald-700" onClick={onHit}>
            Hit
          </Button>
        </div>
      </div>

      <AlertDialog open={confirm !== null} onOpenChange={(isOpen) => !isOpen && setConfirm(null)}>
        {confirm && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{CONFIRM_TEXT[confirm].title}</AlertDialogTitle>
              <AlertDialogDescription>{CONFIRM_TEXT[confirm].description}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2">
              <AlertDialogCancel className="h-12">Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="h-12 bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={confirm === "end" ? onEndGame : onLogout}
              >
                {CONFIRM_TEXT[confirm].action}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </main>
  );
}

/**
 * The game in play, double by double: each double hit so far with its darts and success rate, then the one being
 * aimed at, with the misses at it so far. Back returns to the game as it was.
 */
function GameSoFar({ game, onBack }: { game: Game; onBack: () => void }) {
  const darts = totalDarts(game);
  return (
    <main className="flex min-h-[100dvh] w-full max-w-xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-bold">Game History</h1>
      <p className="text-center text-lg">
        <span className="font-bold">{darts}</span> darts so far,{" "}
        <span className="font-bold">{percentage(game.completed.length, darts)}</span> success rate
      </p>
      <RoundTheBoardDoubles completed={game.completed} current={game.current} />
      <div className="flex justify-center pb-2 pt-4">
        <Button onClick={onBack} className="h-14 px-8 text-lg">
          <ArrowLeft className="mr-2 h-5 w-5" />
          Back to Game
        </Button>
      </div>
    </main>
  );
}
