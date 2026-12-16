"use client";

import { useState } from "react";
import { CalendarDays, Loader2, MapPin, Share2, Trash2, Trophy, User } from "lucide-react";
import RenamePlayerDialog from "@/components/rename-player-dialog";
import TournamentBracket from "@/components/tournament-bracket";
import TournamentResultDialog from "@/components/tournament-result-dialog";
import TournamentScreen from "@/components/tournament-screen";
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
import { useToast } from "@/hooks/use-toast";
import { type ChangeOutcome, useTournament } from "@/hooks/use-tournament";
import { formatCompletedDate } from "@/lib/match-history";
import { type BracketMatch, type BracketRound, formatText, lineOf, type Tournament, tournamentPath } from "@/lib/tournament";

interface TournamentViewProps {
  tournamentId: string;
  /** Back to the list of tournaments: also where a deleted tournament leaves the creator. */
  onBack: () => void;
}

const UPDATED_AT = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

/**
 * A tournament's draw, for anyone signed in, kept up to date (spec: tournaments, D16, D18, D19, D21). Its creator can
 * enter results, rename players and delete it; everyone else sees it read-only.
 */
export default function TournamentView({ tournamentId, onBack }: TournamentViewProps) {
  const { state, isSaving, retry, saveResult, rename, remove } = useTournament(tournamentId);

  if (state.kind !== "ready") {
    return (
      <TournamentScreen title="Tournament" backLabel="Back to Tournaments" onBack={onBack}>
        {state.kind === "loading" && (
          <div className="flex justify-center py-8" role="status" aria-label="Loading the tournament">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        )}
        {state.kind === "notFound" && (
          <p className="py-8 text-center text-lg">This tournament doesn&apos;t exist. It may have been deleted.</p>
        )}
        {state.kind === "error" && (
          <div className="flex flex-col items-center gap-4 py-8 text-center">
            <p className="text-lg">The tournament couldn&apos;t be loaded.</p>
            <Button variant="outline" onClick={retry} className="h-12 px-6 text-base">
              Try again
            </Button>
          </div>
        )}
      </TournamentScreen>
    );
  }

  return (
    <Draw
      tournament={state.tournament}
      updatedAt={state.updatedAt}
      isSaving={isSaving}
      onBack={onBack}
      onSaveResult={saveResult}
      onRename={rename}
      onDelete={async () => {
        if (await remove()) onBack();
      }}
    />
  );
}

interface DrawProps {
  tournament: Tournament;
  updatedAt: Date;
  isSaving: boolean;
  onBack: () => void;
  onSaveResult: (matchIndex: number, result: BracketMatch["result"]) => Promise<ChangeOutcome>;
  onRename: (line: number, name: string) => Promise<ChangeOutcome>;
  onDelete: () => void;
}

function Draw({ tournament, updatedAt, isSaving, onBack, onSaveResult, onRename, onDelete }: DrawProps) {
  const { toast } = useToast();
  const [selected, setSelected] = useState<{ round: BracketRound; match: BracketMatch } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);

  const players = tournament.rounds[0]!.matches.flatMap((match) => [match.top, match.bottom]).filter((name) => name !== null);

  const share = async () => {
    const url = new URL(tournamentPath(tournament.tournamentId), window.location.origin).toString();
    if (navigator.share) {
      try {
        await navigator.share({ title: tournament.name, url });
      } catch {
        // Closed without sharing: nothing to say.
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Link Copied", description: "Anyone signed in to Dartsy can open it." });
    } catch (error) {
      console.error("Couldn't copy the link", error);
      toast({ title: "Couldn't Copy the Link", description: url, variant: "destructive" });
    }
  };

  return (
    <TournamentScreen title={tournament.name} backLabel="Back to Tournaments" onBack={onBack} wide>
      <div className="mb-4 space-y-3 px-2">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <MapPin className="h-4 w-4" aria-hidden />
            <span className="sr-only">Venue: </span>
            {tournament.venueName}
          </li>
          <li className="flex items-center gap-1.5">
            <CalendarDays className="h-4 w-4" aria-hidden />
            {formatCompletedDate(tournament.createdAt)}
          </li>
          <li className="flex items-center gap-1.5">
            <User className="h-4 w-4" aria-hidden />
            Run by {tournament.creatorName}
          </li>
          <li>
            {tournament.playerCount} players · {formatText(tournament.format)}
          </li>
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          {tournament.status === "inProgress" ? (
            <span className="rounded-full bg-red-600 px-3 py-1 text-sm font-semibold text-white">Live</span>
          ) : (
            <span className="rounded-full bg-muted px-3 py-1 text-sm font-semibold">Complete</span>
          )}
          <span className="text-sm text-muted-foreground" aria-live="polite">
            Updated {UPDATED_AT.format(updatedAt)}
          </span>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" onClick={share} className="h-11">
              <Share2 className="mr-2 h-5 w-5" />
              Share
            </Button>
            {tournament.isCreator && (
              <Button variant="outline" onClick={() => setIsConfirmingDelete(true)} className="h-11 text-red-700">
                <Trash2 className="mr-2 h-5 w-5" />
                Delete
              </Button>
            )}
          </div>
        </div>
        {tournament.champion !== null && (
          <div className="flex items-center justify-center gap-3 rounded-md bg-primary p-4 text-primary-foreground">
            <Trophy className="h-8 w-8 shrink-0" aria-hidden />
            <p className="text-xl font-bold">
              <span className="sr-only">Champion: </span>
              {tournament.champion} wins!
            </p>
          </div>
        )}
        {tournament.isCreator && tournament.status === "inProgress" && (
          <p className="text-sm text-muted-foreground">Select a match to enter its result.</p>
        )}
      </div>

      <TournamentBracket
        rounds={tournament.rounds}
        onSelectMatch={tournament.isCreator ? (round, match) => setSelected({ round, match }) : undefined}
      />

      {selected !== null && renaming === null && (
        <TournamentResultDialog
          // A fresh dialog for each match.
          key={selected.match.index}
          round={selected.round}
          match={selected.match}
          isSaving={isSaving}
          onSave={async (result) => {
            if ((await onSaveResult(selected.match.index, result)) !== "failed") setSelected(null);
          }}
          onRename={setRenaming}
          onClose={() => setSelected(null)}
        />
      )}

      {renaming !== null && (
        <RenamePlayerDialog
          name={renaming}
          others={players.filter((player) => player !== renaming)}
          isSaving={isSaving}
          onSave={async (name) => {
            const line = lineOf(tournament, renaming);
            if (line !== null && (await onRename(line, name)) !== "failed") {
              setRenaming(null);
              // The match's names have changed: close it rather than show the old ones.
              setSelected(null);
            }
          }}
          onClose={() => setRenaming(null)}
        />
      )}

      <AlertDialog open={isConfirmingDelete} onOpenChange={setIsConfirmingDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {tournament.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The draw and every result go for everyone. This can&apos;t be undone.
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
    </TournamentScreen>
  );
}
