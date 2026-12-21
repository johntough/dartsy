"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Button } from "@/components/ui/button";
import { describeEffect, effectOf, type CricketTarget, type Standing } from "@/lib/cricket";

interface CricketDartChoiceProps {
  /** The target tapped; null when the choice is closed. */
  target: CricketTarget | null;
  standing: Standing;
  onChoose: (dart: string) => void;
  onCancel: () => void;
}

/** The darts that can land on a target: single, double and treble, or at the bull the outer bull and the bullseye. */
function optionsFor(target: CricketTarget): { dart: string; label: string }[] {
  if (target === 25) {
    return [
      { dart: "S25", label: "Outer bull" },
      { dart: "D25", label: "Bullseye" },
    ];
  }
  return [
    { dart: `S${target}`, label: "Single" },
    { dart: `D${target}`, label: "Double" },
    { dart: `T${target}`, label: "Treble" },
  ];
}

/**
 * Which bed of the tapped target was hit (spec: cricket, D10, D12): each option with what it would do. A small dialog
 * over the board, opened with focus on the first option; Cancel, Escape or a tap outside closes it.
 */
export default function CricketDartChoice({ target, standing, onChoose, onCancel }: CricketDartChoiceProps) {
  return (
    <Dialog.Root open={target !== null} onOpenChange={(isOpen) => !isOpen && onCancel()}>
      {target !== null && (
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
          <Dialog.Content
            // Back to the target on the board, so the keyboard carries on from where it was (D12).
            onCloseAutoFocus={(event) => {
              const board = document.querySelector<SVGElement>(`[data-number="${target}"][role="button"]`);
              if (board !== null) {
                event.preventDefault();
                board.focus();
              }
            }}
            className="fixed left-1/2 top-1/2 z-50 flex w-[min(20rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-2 rounded-xl border bg-card p-4 text-card-foreground shadow-xl"
            aria-describedby={undefined}
          >
            <Dialog.Title className="pb-1 text-lg font-bold">
              {target === 25 ? "Bull: outer or bullseye?" : `${target}: single, double or treble?`}
            </Dialog.Title>
            {optionsFor(target).map(({ dart, label }) => (
              <Button
                key={dart}
                variant="outline"
                className="h-14 justify-between px-4 text-base"
                onClick={() => onChoose(dart)}
              >
                <span className="font-bold">{label}</span>
                <span className="text-sm font-normal text-muted-foreground">{describeEffect(effectOf(standing, "player", dart)!)}</span>
              </Button>
            ))}
            <Dialog.Close asChild>
              <Button variant="ghost" className="h-12 text-base">
                Cancel
              </Button>
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}
