"use client";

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

interface DoublesMissedDialogProps {
  isOpen: boolean;
  /** The darts missed at a double the maths allows, fewest first. */
  options: number[];
  onSelected: (missed: number) => void;
  onCancel: () => void;
}

/**
 * "How many darts missed at a double?", after a visit whose darts at a double can't be worked out from its score
 * (spec: checkout-percentage). Cancel takes the visit back.
 */
export default function DoublesMissedDialog({ isOpen, options, onSelected, onCancel }: DoublesMissedDialogProps) {
  if (!isOpen) return null;

  return (
    <AlertDialog open={isOpen} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-center text-2xl">Darts at a double</AlertDialogTitle>
          <AlertDialogDescription className="text-center">How many darts missed at a double?</AlertDialogDescription>
        </AlertDialogHeader>
        {/* As the checkout dialog: stacked on phones, fewest first, then Cancel; in a row on wider screens. */}
        <AlertDialogFooter className="flex-col gap-2 sm:flex-row sm:justify-center">
          <AlertDialogCancel asChild>
            <Button variant="outline" className="order-last w-full sm:order-none sm:w-auto h-14 text-lg" onClick={onCancel}>
              Cancel
            </Button>
          </AlertDialogCancel>
          {options.map((missed) => (
            <AlertDialogAction asChild key={missed}>
              <Button onClick={() => onSelected(missed)} className="w-full sm:w-auto h-14 text-lg">
                {missed}
              </Button>
            </AlertDialogAction>
          ))}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
