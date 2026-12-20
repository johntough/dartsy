"use client";

import { useState } from "react";
import { Minus, Pencil, Plus } from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  type BracketMatch,
  type BracketRound,
  isValidScore,
  legsToWin,
  type Result,
  type Side,
} from "@/lib/tournament";
import { cn } from "@/lib/utils";

interface TournamentResultDialogProps {
  round: BracketRound;
  match: BracketMatch;
  isSaving: boolean;
  /** A result, or null to clear the one stored. */
  onSave: (result: Result | null) => void;
  onRename: (name: string) => void;
  onClose: () => void;
}

/**
 * A match's result, for the creator (spec: tournaments, D12, D20, D29): each player's legs, from 0 to the legs it takes
 * to win, or a walkover for either. Save is only possible for a score the best of allows, as match-engine checks.
 * Each name can be corrected from here (D28).
 */
export default function TournamentResultDialog({
  round,
  match,
  isSaving,
  onSave,
  onRename,
  onClose,
}: TournamentResultDialogProps) {
  const stored = match.result;
  const [legs, setLegs] = useState(() =>
    stored === null || "walkover" in stored ? { top: 0, bottom: 0 } : { top: stored.top, bottom: stored.bottom },
  );
  const [walkover, setWalkover] = useState<Side | null>(stored !== null && "walkover" in stored ? stored.walkover : null);
  const needed = legsToWin(round.bestOf);
  const canSave = walkover !== null || isValidScore(legs.top, legs.bottom, round.bestOf);

  const setSide = (side: Side, value: number) => {
    setWalkover(null);
    setLegs({ ...legs, [side]: Math.min(Math.max(value, 0), needed) });
  };

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-center text-2xl">
            {round.name}, best of {round.bestOf}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-center">
            First to {needed} {needed === 1 ? "leg" : "legs"}. Or record a walkover if a player didn&apos;t play.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-3">
          {(["top", "bottom"] as const).map((side) => {
            const name = match[side]!;
            return (
              <div key={side} className="space-y-2 rounded-md border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xl font-semibold">{name}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10 shrink-0"
                    aria-label={`Rename ${name}`}
                    onClick={() => onRename(name)}
                  >
                    <Pencil className="h-5 w-5" />
                  </Button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2" role="group" aria-label={`${name}'s legs`}>
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-12 w-12"
                      aria-label={`One leg fewer for ${name}`}
                      disabled={walkover === null && legs[side] === 0}
                      onClick={() => setSide(side, legs[side] - 1)}
                    >
                      <Minus className="h-5 w-5" />
                    </Button>
                    <output className="w-10 text-center text-3xl font-bold tabular-nums" aria-label={`${name}'s legs`}>
                      {walkover === null ? legs[side] : "–"}
                    </output>
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-12 w-12"
                      aria-label={`One leg more for ${name}`}
                      disabled={walkover === null && legs[side] === needed}
                      onClick={() => setSide(side, legs[side] + 1)}
                    >
                      <Plus className="h-5 w-5" />
                    </Button>
                  </div>
                  <Button
                    variant={walkover === side ? "default" : "outline"}
                    aria-pressed={walkover === side}
                    className={cn("h-12 px-3")}
                    onClick={() => setWalkover(walkover === side ? null : side)}
                  >
                    Walkover
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
        <AlertDialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          {stored !== null && (
            <Button variant="outline" className="h-12 text-red-700 dark:text-red-300" disabled={isSaving} onClick={() => onSave(null)}>
              Clear result
            </Button>
          )}
          <div className="flex flex-col gap-2 sm:ml-auto sm:flex-row">
            <Button variant="outline" className="h-12" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button
              className="h-12"
              disabled={!canSave || isSaving}
              onClick={() => onSave(walkover === null ? legs : { walkover })}
            >
              {isSaving ? "Saving…" : "Save Result"}
            </Button>
          </div>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
