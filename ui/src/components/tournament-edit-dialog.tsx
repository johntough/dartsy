"use client";

import { useState } from "react";
import { toFormat, toFormatInputs } from "@/components/tournament-format-input";
import { type GroupOptions, TournamentGroupOptionsInput, TournamentSplitInput } from "@/components/tournament-groups-input";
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
import { DEFAULT_MAX_PLAYERS, type GroupSplit, MIN_GROUP_PLAYERS, splitFor } from "@/lib/group-setup";
import { MAX_PLAYERS, MIN_PLAYERS, type Tournament } from "@/lib/tournament";
import type { TournamentEdit } from "@/lib/tournament-requests";
import { dateProblem, toInputs, toStartsAt } from "@/lib/tournament-time";

interface TournamentEditDialogProps {
  /** The tournament as it was when Edit was chosen. */
  tournament: Tournament;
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
 * Changing a tournament before its draw: its date, time and players (spec: tournament-board-scoring, D30), and with groups,
 * everything about those and its knockout's format (group-tournaments, D5).
 */
export default function TournamentEditDialog({ tournament, isSaving, onSave, onClose }: TournamentEditDialogProps) {
  const [original] = useState(() => toInputs(tournament.startsAt));
  const [start, setStart] = useState(original);
  const [players, setPlayers] = useState(tournament.players);
  const [options, setOptions] = useState(() => groupOptionsOf(tournament));
  const [chosenSplit, setChosenSplit] = useState<GroupSplit | null>(tournament.groupStage ?? null);

  // A start that's passed is fine if it isn't being changed: a player can drop out just before a late draw.
  const startChanged = start.date !== original.date || start.time !== original.time;
  const problem = startChanged ? dateProblem(start.date, new Date()) : null;
  const startsAt = startChanged ? toStartsAt(start) : tournament.startsAt;
  const [fewest, most] = options === null ? [MIN_PLAYERS, MAX_PLAYERS] : [MIN_GROUP_PLAYERS, options.maxPlayers];
  const canSave = startsAt !== null && problem === null && players.length >= fewest && players.length <= most && !isSaving;

  const save = () => {
    if (startsAt === null) return;
    if (options === null) return onSave({ startsAt, players });
    const { format, ...settings } = options;
    onSave({ startsAt, players, format: toFormat(format), groupStage: { ...settings, ...splitFor(players.length, chosenSplit)! } });
  };

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      {/* The players scroll; the buttons stay in view. */}
      <AlertDialogContent className="flex flex-col overflow-hidden">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-2xl">Edit Tournament</AlertDialogTitle>
          <AlertDialogDescription>
            The date, time{options === null ? " and players" : ", players, groups and format"} can be changed until the draw is made.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="-mx-2 min-h-0 flex-1 space-y-6 overflow-y-auto px-2 py-1">
          <TournamentStartInput value={start} onChange={setStart} problem={problem} />
          <TournamentPlayersInput
            players={players}
            onChange={setPlayers}
            min={fewest}
            max={most}
            isPublic={options !== null && tournament.isPublic === true}
          />
          {options !== null && (
            <>
              <section aria-label="Groups" className="border-t pt-4">
                <TournamentSplitInput players={players.length} chosen={chosenSplit} onChoose={setChosenSplit} />
              </section>
              <section aria-label="Format" className="space-y-6 border-t pt-4">
                <TournamentGroupOptionsInput value={options} onChange={setOptions} />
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
