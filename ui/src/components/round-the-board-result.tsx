"use client";

import { Check, ChevronRight, Loader2, RotateCcw, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { SaveState } from "@/hooks/use-round-the-board";
import { successRate, totalDarts, type RoundTheBoardGame } from "@/lib/round-the-board";

interface RoundTheBoardResultProps {
  game: RoundTheBoardGame;
  saveState: SaveState;
  onRetry: () => void;
  onPlayAgain: () => void;
  onDone: () => void;
  /** Leaves the game, as Done does, for Round the Board's history under Stats. */
  onViewHistory: () => void;
}

/**
 * The finished game (spec: round-the-board, D16): how many darts it took, the success rate, and while it's saving or
 * if the save failed, the save (nothing once it's saved, as with a match). Done, back to Practice, is always there: an
 * unsaved game stays on the device and is sent again later. Play Again waits for the save, so it never replaces a game
 * that hasn't been saved. View History, beneath them, leaves the game as Done does and opens Round the Board's history,
 * to compare it with past games: like Done, it's always there.
 */
export default function RoundTheBoardResult({ game, saveState, onRetry, onPlayAgain, onDone, onViewHistory }: RoundTheBoardResultProps) {
  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center p-4">
      <Card className="w-full max-w-md text-center">
        <CardHeader>
          <CardTitle className="text-3xl">Round complete!</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <p className="text-xl">
              Finished in <span className="text-4xl font-bold">{totalDarts(game)}</span> darts
            </p>
            <p className="text-xl">
              <span className="text-4xl font-bold">{successRate(game)}</span> success rate
            </p>
          </div>

          <div className="min-h-12 text-muted-foreground" role="status">
            {saveState === "saving" && (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Saving…
              </span>
            )}
            {saveState === "failed" && (
              <span className="flex flex-col items-center gap-2">
                Couldn&apos;t save this game. It&apos;s kept on this device until it&apos;s saved.
                <Button variant="outline" onClick={onRetry}>
                  Retry
                </Button>
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Button variant="outline" className="h-12 text-base" onClick={onDone}>
              <Check />
              Done
            </Button>
            <Button className="h-12 text-base" onClick={onPlayAgain} disabled={saveState !== "saved"}>
              <RotateCcw />
              Play Again
            </Button>
          </div>
          <Button variant="ghost" className="-mt-3 h-12 w-full gap-3 text-base" onClick={onViewHistory}>
            <Target />
            View History
            <ChevronRight className="text-muted-foreground" />
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
