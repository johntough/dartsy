"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface FirstThrowerDialogProps {
  open: boolean;
  /** The player who would throw first. */
  playerName: string;
  onConfirm: () => void;
  /** Confirmed or cancelled. */
  onClose: () => void;
}

/** Confirms a change of who throws first, before the match begins. */
export default function FirstThrowerDialog({ open, playerName, onConfirm, onClose }: FirstThrowerDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      {/* The title says it all: no description. */}
      <AlertDialogContent aria-describedby={undefined}>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-center text-2xl">{playerName} to throw first</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-12 text-lg">Cancel</AlertDialogCancel>
          <AlertDialogAction className="h-12 text-lg" onClick={onConfirm}>
            Confirm
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
