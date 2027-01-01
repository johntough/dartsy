"use client";

import type { ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ActionDialogProps {
  title: string;
  description: string;
  action: string;
  canAct?: boolean;
  /** Something's lost by it: the button is red. */
  isDangerous?: boolean;
  /** While it's being done, neither button can be pressed. */
  isBusy?: boolean;
  onAct: () => void;
  onClose: () => void;
  children?: ReactNode;
}

/** Asks before doing something, or for what it needs: its action, and Cancel. */
export default function ActionDialog({
  title,
  description,
  action,
  canAct = true,
  isDangerous = false,
  isBusy = false,
  onAct,
  onClose,
  children,
}: ActionDialogProps) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && !isBusy && onClose()}>
      <AlertDialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            onAct();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="text-2xl wrap-anywhere">{title}</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">{description}</AlertDialogDescription>
          </AlertDialogHeader>
          {children}
          <AlertDialogFooter className="gap-2">
            <Button type="button" variant="outline" className="h-12" disabled={isBusy} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              className={cn("h-12", isDangerous && "bg-red-700 text-white hover:bg-red-800")}
              disabled={!canAct || isBusy}
            >
              {action}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
