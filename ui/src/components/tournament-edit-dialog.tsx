"use client";

import { useState } from "react";
import { toFormat, toFormatInputs } from "@/components/tournament-format-input";
import { type GroupOptions, TournamentGroupOptionsInput, TournamentSplitInput } from "@/components/tournament-groups-input";
import TournamentMaximumInput from "@/components/tournament-maximum-input";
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
import { DEFAULT_MAX_PLAYERS, type GroupSplit, playersToSplit, splitFor } from "@/lib/group-setup";
import { type Registration, type Tournament } from "@/lib/tournament";
import { lowestMaximum, playerLimits, readMaximum } from "@/lib/tournament-players";
import type { TournamentEdit } from "@/lib/tournament-requests";
import { dateProblem, toInputs, toStartsAt } from "@/lib/tournament-time";

interface TournamentEditDialogProps {
  /** The tournament as it was when Edit was chosen. */
  tournament: Tournament & { registration: Registration };
  isSaving: boolean;
  onSave: (edit: TournamentEdit) => void;
  onClose: () => void;
}

/** A tournament's group settings, as the wizard has them; null for a knockout alone. */
function groupOptionsOf({ groupStage, scoring, format }: Tournament): GroupOptions | null {
  if (groupStage === undefined || scoring === null) return null;
  const { maxPlayers = DEFAULT_MAX_PLAYERS, bestOf } = groupStage;
  return { maxPlayers, bestOf, startingScore: scoring.startingScore, format: toFormatInputs(format) };
}

/**
 * Changing a tournament before its draw: its date, time and maximum (spec: tournament-board-scoring, D30;
 * tournament-registration, D13), and with groups, everything about those and its knockout's format (group-tournaments, D5).
 * Its players have a screen of their own.
 */
export default function TournamentEditDialog({ tournament, isSaving, onSave, onClose }: TournamentEditDialogProps) {
  const [original] = useState(() => toInputs(tournament.startsAt));
  const [start, setStart] = useState(original);
  const { registration, players } = tournament;
  const [typedMaximum, setTypedMaximum] = useState(String(registration.maxPlayers));
  const [options, setOptions] = useState(() => groupOptionsOf(tournament));
  const [chosenSplit, setChosenSplit] = useState<GroupSplit | null>(tournament.groupStage ?? null);

  // A start that's passed is fine if it isn't being changed: a player can drop out just before a late draw.
  const startChanged = start.date !== original.date || start.time !== original.time;
  const problem = startChanged ? dateProblem(start.date, new Date()) : null;
  const startsAt = startChanged ? toStartsAt(start) : tournament.startsAt;
  const lowest = lowestMaximum(registration, options !== null);
  const maxPlayers = options === null ? readMaximum(typedMaximum, lowest, playerLimits(false).most) : options.maxPlayers;
  const canSave = startsAt !== null && problem === null && maxPlayers !== null && !isSaving;
  const toSplit = playersToSplit(players.length, maxPlayers ?? 0);

  const save = () => {
    if (startsAt === null || maxPlayers === null) return;
    if (options === null) return onSave({ startsAt, maxPlayers });
    const { format, ...settings } = options;
    onSave({ startsAt, format: toFormat(format), groupStage: { ...settings, ...splitFor(toSplit, chosenSplit)! } });
  };

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      {/* The settings scroll; the buttons stay in view. */}
      <AlertDialogContent className="flex flex-col overflow-hidden">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-2xl">Edit Tournament</AlertDialogTitle>
          <AlertDialogDescription>
            The date, time{options === null ? " and maximum" : ", maximum, groups and format"} can be changed until the draw is made. To add or remove
            players, use Players on the tournament&apos;s page.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="-mx-2 min-h-0 flex-1 space-y-6 overflow-y-auto px-2 py-1">
          <TournamentStartInput value={start} onChange={setStart} problem={problem} />
          {options === null && <TournamentMaximumInput value={typedMaximum} onChange={setTypedMaximum} lowest={lowest} />}
          {options !== null && (
            <>
              <section aria-label="Groups" className="border-t pt-4">
                <TournamentSplitInput players={toSplit} isExpected={toSplit !== players.length} chosen={chosenSplit} onChoose={setChosenSplit} />
              </section>
              <section aria-label="Format" className="space-y-6 border-t pt-4">
                <TournamentGroupOptionsInput value={options} onChange={setOptions} lowest={lowest} />
              </section>
            </>
          )}
        </div>
        <AlertDialogFooter className="gap-2">
          <Button variant="outline" className="h-12" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button className="h-12" onClick={save} disabled={!canSave}>
            {isSaving ? "Saving…" : "Save Changes"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
