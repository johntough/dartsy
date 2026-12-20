"use client";

import { useState } from "react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NAME_INPUT_PROPS } from "@/lib/name-input";
import { nameProblem } from "@/lib/tournament-names";

interface RenamePlayerDialogProps {
  name: string;
  /** Every other player's name: a new name mustn't be one of them. */
  others: string[];
  isSaving: boolean;
  onSave: (name: string) => void;
  onClose: () => void;
}

/** Correcting a misspelt name after the draw (spec: tournaments, D28). The player stays where they are in the draw. */
export default function RenamePlayerDialog({ name, others, isSaving, onSave, onClose }: RenamePlayerDialogProps) {
  const [typed, setTyped] = useState(name);
  const changed = typed.trim() !== name;
  const problem = changed ? nameProblem(typed, others) : null;
  const canSave = changed && problem === null && !isSaving;

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSave) onSave(typed.trim());
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="text-2xl">Rename {name}</AlertDialogTitle>
            <AlertDialogDescription>The player keeps their place and results in the draw.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="renamePlayer" className="text-lg">
              Name
            </Label>
            <Input
              id="renamePlayer"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              {...NAME_INPUT_PROPS}
              className="h-14 text-xl"
              aria-invalid={problem !== null}
              aria-describedby={problem === null ? undefined : "renameProblem"}
            />
            {problem !== null && (
              <p id="renameProblem" className="text-sm text-red-700 dark:text-red-300">
                {problem}
              </p>
            )}
          </div>
          <AlertDialogFooter className="gap-2">
            <Button type="button" variant="outline" className="h-12" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" className="h-12" disabled={!canSave}>
              {isSaving ? "Saving…" : "Save Name"}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
