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

interface FirstThrowerDialogProps {
  open: boolean;
  /** The player who would throw first. */
  playerName: string;
  onConfirm: () => void;
  /** Confirmed or cancelled. */
  onClose: () => void;
}

/** Confirms a change of who throws first, before the match begins. Styled like the match menu's confirmations. */
export default function FirstThrowerDialog({ open, playerName, onConfirm, onClose }: FirstThrowerDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Game on!</AlertDialogTitle>
          <AlertDialogDescription>{playerName} to throw first</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel className="h-12">Cancel</AlertDialogCancel>
          {/* Green, like the keypad's Enter, a shade darker: white on green-600 is too faint at this text size. */}
          <AlertDialogAction className="h-12 bg-green-700 text-white hover:bg-green-800" onClick={onConfirm}>
            Confirm
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
