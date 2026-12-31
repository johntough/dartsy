"use client";

import { useState } from "react";
import { Pencil, ShieldCheck, Shuffle, Trash2 } from "lucide-react";
import TournamentBoardsPanel from "@/components/tournament-boards-panel";
import TournamentEditDialog from "@/components/tournament-edit-dialog";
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
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { ChangeOutcome } from "@/hooks/use-tournament";
import type { Tournament } from "@/lib/tournament";
import type { TournamentEdit } from "@/lib/tournament-requests";

interface TournamentManagePanelProps {
  tournament: Tournament;
  isSaving: boolean;
  onMakeDraw: () => Promise<ChangeOutcome>;
  /** `from` is the copy the change was made from: one changed elsewhere since is refused. */
  onEdit: (from: Tournament, edit: TournamentEdit) => Promise<ChangeOutcome>;
  onDelete: () => void;
  onSetBoardCount: (boardCount: number) => void;
  onUnpair: (board: number) => void;
  onRefresh: () => void;
  onAdministrators: () => void;
  /** Whether anyone with the link can view it (spec: group-tournaments, D30). */
  onSetVisibility: (isPublic: boolean) => void;
}

/**
 * What only those who run a tournament can do (spec: tournament-board-scoring, D17, D28, D30; group-tournaments, D51): make
 * the draw and edit it before then, and run the boards of a scored one until it's finished; and for its creator alone,
 * delete it at any time. Never shown to anyone else, and tournament-service refuses anyone else.
 */
export default function TournamentManagePanel({
  tournament,
  isSaving,
  onMakeDraw,
  onEdit,
  onDelete,
  onSetBoardCount,
  onUnpair,
  onRefresh,
  onAdministrators,
  onSetVisibility,
}: TournamentManagePanelProps) {
  const [confirming, setConfirming] = useState<"draw" | "delete" | null>(null);
  const [editing, setEditing] = useState<Tournament | null>(null);
  const isDrawn = tournament.status !== "upcoming";
  const { groupStage } = tournament;
  // Each group has a match waiting for its board as soon as it's drawn (spec: group-tournaments, D6).
  const unpaired = isDrawn || groupStage === undefined ? [] : (tournament.boards ?? []).filter(({ paired }) => !paired).map(({ board }) => board);
  const close = (open: boolean) => !open && setConfirming(null);

  return (
    <section aria-labelledby="manageTournament" className="rounded-md border p-3">
      <h2 id="manageTournament" className="mb-2 font-semibold">
        Manage Tournament
      </h2>
      <div className="flex flex-wrap gap-2">
        {!isDrawn && (
          <>
            <Button
              onClick={() => setConfirming("draw")}
              disabled={isSaving || unpaired.length > 0}
              aria-describedby={unpaired.length > 0 ? "unpairedNote" : undefined}
              className="h-12 px-5 text-base"
            >
              <Shuffle className="mr-2 h-5 w-5" />
              Make the Draw
            </Button>
            <Button variant="outline" onClick={() => setEditing(tournament)} disabled={isSaving} className="h-12 text-base">
              <Pencil className="mr-2 h-5 w-5" />
              Edit
            </Button>
          </>
        )}
        <Button variant="outline" onClick={onAdministrators} className="h-12 text-base">
          <ShieldCheck className="mr-2 h-5 w-5" />
          Administrators
        </Button>
        {tournament.isCreator && (
          <Button
            variant="outline"
            onClick={() => setConfirming("delete")}
            disabled={isSaving}
            className="h-12 text-base text-red-700 dark:text-red-300"
          >
            <Trash2 className="mr-2 h-5 w-5" />
            Delete
          </Button>
        )}
      </div>
      {unpaired.length > 0 && (
        <p id="unpairedNote" className="mt-2 text-sm text-muted-foreground">
          Pair every board before making the draw. Not paired yet: {unpaired.map((board) => `Board ${board}`).join(", ")}.
        </p>
      )}

      {tournament.isPublic !== undefined && (
        <div className="mt-3 space-y-1 border-t pt-3">
          <div className="flex min-h-11 items-center justify-between gap-4">
            <Label htmlFor="isPublic" className="text-base">
              Anyone with the link can view
            </Label>
            <Switch
              id="isPublic"
              checked={tournament.isPublic}
              onCheckedChange={onSetVisibility}
              disabled={isSaving}
              aria-describedby="isPublicNote"
            />
          </div>
          <p id="isPublicNote" className="text-sm text-muted-foreground">
            {tournament.isPublic
              ? `${isDrawn ? "Anyone" : "Once the draw is made, anyone"} can see this tournament, including players' names. Turn this off to show it only to signed-in Dartsy players.`
              : "Only signed-in Dartsy players can see this tournament."}
          </p>
        </div>
      )}

      {tournament.scoring !== null && tournament.boards !== undefined && tournament.status !== "complete" && (
        <TournamentBoardsPanel
          tournament={tournament}
          boards={tournament.boards}
          boardCount={tournament.scoring.boardCount}
          isSaving={isSaving}
          onSetBoardCount={onSetBoardCount}
          onUnpair={onUnpair}
          onRefresh={onRefresh}
        />
      )}

      {editing !== null && (
        <TournamentEditDialog
          tournament={editing}
          isSaving={isSaving}
          onSave={async (edit) => {
            if ((await onEdit(editing, edit)) !== "failed") setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}

      {/* Closes by itself if the draw is made on another device. */}
      <AlertDialog open={confirming === "draw" && !isDrawn} onOpenChange={close}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Make the draw?</AlertDialogTitle>
            <AlertDialogDescription>
              {groupStage === undefined
                ? `${tournament.playerCount} players will be drawn at random. Players can't be added or removed afterwards.`
                : `${tournament.playerCount} players will be drawn at random into ${groupStage.groupCount} groups. Make it once everyone has arrived: it can't be undone, and players can't be added afterwards.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-12">Not Yet</AlertDialogCancel>
            <AlertDialogAction className="h-12" onClick={() => void onMakeDraw()}>
              Make the Draw
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirming === "delete"} onOpenChange={close}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {tournament.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {isDrawn ? "The draw and every result go for everyone." : "It goes for everyone."} This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-12">Keep It</AlertDialogCancel>
            <AlertDialogAction className="h-12 bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={onDelete}>
              Delete Tournament
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
