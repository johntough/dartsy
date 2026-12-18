"use client";

import { useState } from "react";
import TournamentPlayersInput from "@/components/tournament-players-input";
import TournamentStartInput from "@/components/tournament-start-input";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { MIN_PLAYERS, type Tournament } from "@/lib/tournament";
import type { TournamentEdit } from "@/lib/tournament-requests";
import { dateProblem, toInputs, toStartsAt } from "@/lib/tournament-time";

interface TournamentEditDialogProps {
  /** The tournament as it was when Edit was chosen. */
  tournament: Tournament;
  isSaving: boolean;
  onSave: (edit: TournamentEdit) => void;
  onClose: () => void;
}

/** Changing a tournament's date, time and players before its draw (spec: tournament-board-scoring, D30). */
export default function TournamentEditDialog({ tournament, isSaving, onSave, onClose }: TournamentEditDialogProps) {
  const [original] = useState(() => toInputs(tournament.startsAt));
  const [start, setStart] = useState(original);
  const [players, setPlayers] = useState(tournament.players);

  // A start that's passed is fine if it isn't being changed: a player can drop out just before a late draw.
  const startChanged = start.date !== original.date || start.time !== original.time;
  const problem = startChanged ? dateProblem(start.date, new Date()) : null;
  const startsAt = startChanged ? toStartsAt(start) : tournament.startsAt;
  const canSave = startsAt !== null && problem === null && players.length >= MIN_PLAYERS && !isSaving;

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      {/* The players scroll; the buttons stay in view. */}
      <AlertDialogContent className="flex flex-col overflow-hidden">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-2xl">Edit Tournament</AlertDialogTitle>
          <AlertDialogDescription>The date, time and players can be changed until the draw is made.</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="-mx-2 min-h-0 flex-1 space-y-6 overflow-y-auto px-2 py-1">
          <TournamentStartInput value={start} onChange={setStart} problem={problem} />
          <TournamentPlayersInput players={players} onChange={setPlayers} />
        </div>
        <AlertDialogFooter className="gap-2">
          <Button variant="outline" className="h-12" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button className="h-12" onClick={() => startsAt !== null && onSave({ startsAt, players })} disabled={!canSave}>
            {isSaving ? "Saving…" : "Save Changes"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
