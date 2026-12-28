"use client";

import { Check, ChevronRight, Loader2, RotateCcw, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { SaveState } from "@/hooks/use-practice-game";

export interface PracticeResultProps {
  title: string;
  /** A short line above the title, in the theme's primary (Cricket's "Cricket · closed out"). */
  eyebrow?: string;
  /** How the game went. */
  children: React.ReactNode;
  saveState: SaveState;
  onRetry: () => void;
  onPlayAgain: () => void;
  onDone: () => void;
  /** Leaves the game, as Done does, for the game's history under Stats. */
  onViewHistory: () => void;
}

/**
 * A finished practice game (specs: round-the-board, D16; bobs-27): how it went, and while it's saving or if the save
 * failed, the save (nothing once it's saved, as with a match). Done, back to Practice, is always there: an unsaved game
 * stays on the device and is sent again later. Play Again waits for the save, so it never replaces a game that hasn't
 * been saved. View History, beneath them, leaves the game as Done does and opens the game's own history, to compare it
 * with past games: like Done, it's always there.
 */
export default function PracticeResult({ title, eyebrow, children, saveState, onRetry, onPlayAgain, onDone, onViewHistory }: PracticeResultProps) {
  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center p-4">
      <Card className="w-full max-w-md text-center">
        <CardHeader>
          {eyebrow !== undefined && <p className="text-sm font-semibold text-primary">{eyebrow}</p>}
          <CardTitle className="text-3xl">
            <h1>{title}</h1>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">{children}</div>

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
