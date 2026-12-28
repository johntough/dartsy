"use client";

import { useState } from "react";
import { ArrowLeft, Flag, Undo2 } from "lucide-react";
import Finish121Attempts from "@/components/finish-121-attempts";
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
  LAST_TARGET,
  MAX_ATTEMPTS,
  MISSED,
  RESULTS,
  after,
  canAttempt,
  canResult,
  enterAttempt,
  formatAttempts,
  formatResult,
  hasAttempt,
  highestOf,
  isFinished,
  standingOf,
  type Finish121Game as Game,
} from "@/lib/finish-121";
import { cn } from "@/lib/utils";

interface Finish121GameProps {
  game: Game;
  onEnterAttempt: (result: number) => void;
  onUndo: () => void;
  onFinish: () => void;
  onEndGame: () => void;
  onLogout: () => void;
}

/** What's being asked: whether to finish here, or whether 170 really was checked out, and within how many darts. */
type Question = "finish" | { checkedOut: number } | null;

/**
 * 121 Finish in play (spec: 121-finish): the target, the base, the highest checkout so far, and a button for each way an
 * attempt can go (D3), with Undo for a mistap. Finish, and checking out 170, ask first, as a finished game is saved at
 * once and can't be undone (D1).
 */
export default function Finish121Game({ game, onEnterAttempt, onUndo, onFinish, onEndGame, onLogout }: Finish121GameProps) {
  const [isHistoryVisible, setIsHistoryVisible] = useState(false);
  useHeadingFocus(isHistoryVisible);
  const [question, setQuestion] = useState<Question>(null);

  if (isHistoryVisible) {
    return <GameSoFar game={game} onBack={() => setIsHistoryVisible(false)} />;
  }

  const standing = standingOf(game.attempts);
  const { target, base } = standing;
  const highest = highestOf(game.attempts);
  const isFull = !canAttempt(game);
  const enter = (result: number) => {
    if (isFinished(enterAttempt(game, result))) setQuestion({ checkedOut: result });
    else onEnterAttempt(result);
  };

  return (
    <main className="flex min-h-[100dvh] w-full max-w-xl flex-col gap-3 p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">121 Finish</h1>
        <PracticeMenu game="121 Finish" onShowHistory={() => setIsHistoryVisible(true)} onEndGame={onEndGame} onLogout={onLogout} />
      </div>

      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
        {/* Announced as the target changes, for screen readers. */}
        <p aria-live="polite">
          <span className="block text-lg text-muted-foreground">Check out</span>{" "}
          <span className="block text-8xl font-bold tabular-nums">{target}</span>
        </p>
        <dl className="flex justify-center gap-6 text-lg text-muted-foreground">
          <div className="flex gap-1">
            <dt>Base:</dt>
            <dd className="font-semibold text-foreground">{base}</dd>
          </div>
          <div className="flex gap-1">
            <dt>Attempts:</dt>
            <dd className="font-semibold text-foreground">{game.attempts.length}</dd>
          </div>
          <div className="flex gap-1">
            <dt>Highest:</dt>
            <dd className="font-semibold text-foreground">{highest?.checkout ?? "–"}</dd>
          </div>
        </dl>
        <p className="text-sm text-muted-foreground">
          {isFull
            ? `That's ${MAX_ATTEMPTS} attempts, the most a game can have.`
            : `Nine darts. ${target === LAST_TARGET ? "Check it out to complete the game" : `Check it out for ${target + 1}`}, miss for ${after(standing, MISSED).target}.`}
        </p>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex justify-center gap-3">
          <Button variant="outline" className="h-11 px-6 text-base" onClick={onUndo} disabled={!hasAttempt(game)}>
            <Undo2 />
            Undo
          </Button>
          <Button variant="outline" className="h-11 px-6 text-base" onClick={() => setQuestion("finish")} disabled={!hasAttempt(game)}>
            <Flag />
            Finish
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-3" role="group" aria-label={`How your attempt at ${target} went`}>
          {RESULTS.map((result) => (
            <Button
              key={result}
              className={cn(
                "h-20 text-xl font-bold text-white",
                result === MISSED ? "bg-red-600 hover:bg-red-700" : "bg-emerald-700 hover:bg-emerald-800",
              )}
              onClick={() => enter(result)}
              disabled={isFull || !canResult(target, result)}
            >
              {formatResult(result)}
            </Button>
          ))}
        </div>
      </div>

      <AlertDialog open={question !== null} onOpenChange={(isOpen) => !isOpen && setQuestion(null)}>
        {question !== null && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{question === "finish" ? "Finish the game?" : `Checked out ${LAST_TARGET}?`}</AlertDialogTitle>
              <AlertDialogDescription>
                {question !== "finish"
                  ? "That completes the game."
                  : highest === null
                    ? "You haven't checked out yet."
                    : `Your highest checkout is ${highest.checkout}, in ${formatAttempts(highest.attempts)}.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2">
              <AlertDialogCancel className="h-12">Go back</AlertDialogCancel>
              <AlertDialogAction
                className="h-12"
                onClick={() => (question === "finish" ? onFinish() : onEnterAttempt(question.checkedOut))}
              >
                Finish
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </main>
  );
}

/** The game in play, attempt by attempt. Back returns to the game as it was. */
function GameSoFar({ game, onBack }: { game: Game; onBack: () => void }) {
  return (
    <main className="flex min-h-[100dvh] w-full max-w-xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-bold">Game History</h1>
      {game.attempts.length === 0 ? (
        <p className="py-8 text-center text-lg text-muted-foreground">No attempts yet. You start on {standingOf([]).target}.</p>
      ) : (
        <Finish121Attempts attempts={game.attempts} />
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
