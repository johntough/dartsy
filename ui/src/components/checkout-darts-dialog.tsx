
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
import { Target } from "lucide-react";
import { checkoutDartCounts } from "@/lib/visit";

interface CheckoutDartsDialogProps {
  isOpen: boolean;
  score: number;
  onDartsSelected: (darts: number) => void;
  onCancel: () => void;
}

export default function CheckoutDartsDialog({
  isOpen,
  score,
  onDartsSelected,
  onCancel,
}: CheckoutDartsDialogProps) {
  if (!isOpen) return null;

  const dartOptions = checkoutDartCounts(score);

  return (
    <AlertDialog open={isOpen} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-500/10 text-green-500">
            <Target className="h-10 w-10" />
          </div>
          <AlertDialogTitle className="text-center text-2xl">
            Checkout Successful!
          </AlertDialogTitle>
          <AlertDialogDescription className="text-center">
            How many darts did you use for the {score} checkout?
          </AlertDialogDescription>
        </AlertDialogHeader>
        {/* Stacked on phones: 1, 2, 3 darts from the top, then Cancel. In a row on wider screens: Cancel first. */}
        <AlertDialogFooter className="flex-col gap-2 sm:flex-row sm:justify-center">
           <AlertDialogCancel asChild>
            <Button variant="outline" className="order-last w-full sm:order-none sm:w-auto h-14 text-lg" onClick={onCancel}>Cancel</Button>
          </AlertDialogCancel>
          {dartOptions.map((darts) => (
            <AlertDialogAction asChild key={darts}>
              <Button
                onClick={() => onDartsSelected(darts)}
                className="w-full sm:w-auto h-14 text-lg"
              >
                {darts} {darts === 1 ? "Dart" : "Darts"}
              </Button>
            </AlertDialogAction>
          ))}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
