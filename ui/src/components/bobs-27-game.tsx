"use client";

import { useState } from "react";
import { ArrowLeft, Undo2 } from "lucide-react";
import Bobs27Rounds from "@/components/bobs-27-rounds";
import Dartboard from "@/components/dartboard";
import PracticeMenu from "@/components/practice-menu";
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
import { Button } from "@/components/ui/button";
import { useHeadingFocus } from "@/hooks/use-heading-focus";
import {
  DARTS_PER_ROUND,
  ROUNDS,
  canUndo,
  enterRound,
  formatHits,
  formatPoints,
  formatScore,
  isBust,
  isFinished,
  roundValue,
  roundsOf,
  scoreOf,
  targetName,
  type Bobs27Game as Game,
} from "@/lib/bobs-27";
import { cn } from "@/lib/utils";

interface Bobs27GameProps {
  game: Game;
  onEnterRound: (hits: number) => void;
  onUndo: () => void;
  onEndGame: () => void;
  onLogout: () => void;
}

/**
 * Bob's 27 in play (spec: bobs-27): the board with the target lit, the score, what the round is worth, and a button for
 * each number of hits the three darts can have (D3), with Undo for a mistap. One that would end the game asks first, as
 * a finished game is saved at once and can't be undone (D4).
 */
export default function Bobs27Game({ game, onEnterRound, onUndo, onEndGame, onLogout }: Bobs27GameProps) {
  const [isHistoryVisible, setIsHistoryVisible] = useState(false);
  useHeadingFocus(isHistoryVisible);
  /** The hits that would end the game, while it asks. */
  const [ending, setEnding] = useState<number | null>(null);

  if (isHistoryVisible) {
    return <GameSoFar game={game} onBack={() => setIsHistoryVisible(false)} />;
  }

  const round = game.hits.length + 1;
  const value = roundValue(round);
  const missed = roundsOf(game.hits).filter(({ hits }) => hits === 0).map(({ round }) => round);
  const enter = (hits: number) => {
    if (isFinished(enterRound(game, hits))) setEnding(hits);
    else onEnterRound(hits);
  };

  return (
    <main className="flex h-[100dvh] w-full max-w-xl flex-col gap-3 overflow-hidden p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Bob&apos;s 27</h1>
        <PracticeMenu game="Bob's 27" onShowHistory={() => setIsHistoryVisible(true)} onEndGame={onEndGame} onLogout={onLogout} />
      </div>

      <div className="text-center">
        {/* Announced as the target moves on, for screen readers. */}
        <p className="text-3xl font-bold" aria-live="polite">
          {targetName(round)}
        </p>
        <dl className="mt-1 flex justify-center gap-6 text-muted-foreground">
          <div className="flex gap-1" aria-live="polite" aria-atomic="true">
            <dt>Score:</dt>
            <dd className="font-semibold text-foreground">{scoreOf(game.hits)}</dd>
          </div>
          <div className="flex gap-1">
            <dt>Round:</dt>
            <dd className="font-semibold text-foreground">
              {round}/{ROUNDS}
            </dd>
          </div>
        </dl>
        <p className="mt-1 text-sm text-muted-foreground">
          {formatPoints(value)} for each hit, {formatPoints(-value)} for none
        </p>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center">
        <Dartboard
          target={round === ROUNDS ? "bullseye" : round}
          doublesHit={game.hits.length}
          missed={missed}
          className="h-full max-h-full w-full max-w-full"
        />
      </div>

      <div className="flex flex-col gap-2">
        <Button variant="outline" className="h-11 self-center px-6 text-base" onClick={onUndo} disabled={!canUndo(game)}>
          <Undo2 />
          Undo
        </Button>
        <div className="grid grid-cols-4 gap-3" role="group" aria-label={`How many of your ${DARTS_PER_ROUND} darts hit`}>
          {Array.from({ length: DARTS_PER_ROUND + 1 }, (_, hits) => (
            <Button
              key={hits}
              className={cn(
                "h-20 px-1 text-lg font-bold text-white",
                hits === 0 ? "bg-red-600 hover:bg-red-700" : "bg-emerald-700 hover:bg-emerald-800",
              )}
              onClick={() => enter(hits)}
            >
              {formatHits(hits)}
            </Button>
          ))}
        </div>
      </div>

      <AlertDialog open={ending !== null} onOpenChange={(isOpen) => !isOpen && setEnding(null)}>
        {ending !== null && <EndingQuestion game={game} hits={ending} onConfirm={() => onEnterRound(ending)} />}
      </AlertDialog>
    </main>
  );
}

/** Asks before entering the round that ends the game: what it was, and the score it leaves. */
function EndingQuestion({ game, hits, onConfirm }: { game: Game; hits: number; onConfirm: () => void }) {
  const { hits: allHits } = enterRound(game, hits);
  const score = scoreOf(allHits);
  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{isBust(score) ? "Is that a bust?" : "Finish the game?"}</AlertDialogTitle>
        <AlertDialogDescription>
          {formatHits(hits)} at {allHits.length === ROUNDS ? "the bullseye" : targetName(allHits.length).toLowerCase()}: you
          finish on {formatScore(score)}.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter className="gap-2">
        <AlertDialogCancel className="h-12">Go back</AlertDialogCancel>
        <AlertDialogAction className="h-12" onClick={onConfirm}>
          Finish
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}

/** The game in play, round by round. Back returns to the game as it was. */
function GameSoFar({ game, onBack }: { game: Game; onBack: () => void }) {
  return (
    <main className="flex min-h-[100dvh] w-full max-w-xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-bold">Game History</h1>
      {game.hits.length === 0 ? (
        <p className="py-8 text-center text-lg text-muted-foreground">No rounds yet. You start on {scoreOf([])}.</p>
      ) : (
        <Bobs27Rounds hits={game.hits} />
      )}
      <div className="flex justify-center pb-2 pt-4">
        <Button onClick={onBack} className="h-14 px-8 text-lg">
          <ArrowLeft className="mr-2 h-5 w-5" />
          Back to Game
        </Button>
      </div>
    </main>
  );
}
