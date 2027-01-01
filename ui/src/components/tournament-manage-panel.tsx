"use client";

import { useState } from "react";
import { Pencil, ShieldCheck, Shuffle, Trash2, Users } from "lucide-react";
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
import { drawText, drawWaits } from "@/lib/tournament-players";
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
  /** Opens who's in it, before the draw (spec: tournament-registration, D16). */
  onPlayers: () => void;
  /** Whether anyone with the link can view it (spec: group-tournaments, D30). */
  onSetVisibility: (isPublic: boolean) => void;
}

/**
 * What only those who run a tournament can do (spec: tournament-board-scoring, D17, D28, D30; group-tournaments, D51): make
 * the draw, and change it and its players before then, and run the boards of a scored one until it's finished; and for its creator alone,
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
  onPlayers,
  onSetVisibility,
}: TournamentManagePanelProps) {
  const [confirming, setConfirming] = useState<"draw" | "delete" | null>(null);
  const [editing, setEditing] = useState<Tournament | null>(null);
  const isDrawn = tournament.status !== "upcoming";
  const waits = isDrawn ? [] : drawWaits(tournament);
  const { registration } = editing ?? tournament;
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
              disabled={isSaving || waits.length > 0}
              aria-describedby={waits.length > 0 ? "drawWaits" : undefined}
              className="h-12 px-5 text-base"
            >
              <Shuffle className="mr-2 h-5 w-5" />
              Make the Draw
            </Button>
            <Button variant="outline" onClick={onPlayers} className="h-12 text-base">
              <Users className="mr-2 h-5 w-5" />
              Players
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
      {waits.length > 0 && (
        <p id="drawWaits" className="mt-2 text-sm text-muted-foreground">
          {waits.join(" ")}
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

      {editing !== null && registration !== null && (
        <TournamentEditDialog
          tournament={{ ...editing, registration }}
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
            <AlertDialogDescription>{drawText(tournament)}</AlertDialogDescription>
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
