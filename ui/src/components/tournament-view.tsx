"use client";

import { useState } from "react";
import { CalendarDays, Loader2, MapPin, Share2, Trophy, User } from "lucide-react";
import RenamePlayerDialog from "@/components/rename-player-dialog";
import TournamentBracket from "@/components/tournament-bracket";
import TournamentManagePanel from "@/components/tournament-manage-panel";
import TournamentResultDialog from "@/components/tournament-result-dialog";
import TournamentScreen from "@/components/tournament-screen";
import TournamentSummary from "@/components/tournament-summary";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { type ChangeOutcome, useTournament } from "@/hooks/use-tournament";
import { type BracketMatch, type BracketRound, lineOf, type Tournament, tournamentPath } from "@/lib/tournament";
import type { TournamentEdit } from "@/lib/tournament-requests";
import { formatStart, type Phase, phaseOf } from "@/lib/tournament-time";

interface TournamentViewProps {
  tournamentId: string;
  /** Back to the list of tournaments: also where a deleted tournament leaves the creator. */
  onBack: () => void;
}

/**
 * A tournament, for anyone signed in, kept up to date (spec: tournaments, D16, D18, D19, D21): a summary until its draw
 * is made, then its bracket (tournament-board-scoring, D29). Its creator has a panel to manage it, and can enter results
 * and rename players; everyone else sees it read-only.
 */
export default function TournamentView({ tournamentId, onBack }: TournamentViewProps) {
  const { state, isSaving, retry, makeDraw, edit, saveResult, rename, remove } = useTournament(tournamentId);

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
    <Details
      tournament={state.tournament}
      isSaving={isSaving}
      onBack={onBack}
      onMakeDraw={makeDraw}
      onEdit={edit}
      onSaveResult={saveResult}
      onRename={rename}
      onDelete={async () => {
        if (await remove()) onBack();
      }}
    />
  );
}

interface DetailsProps {
  tournament: Tournament;
  isSaving: boolean;
  onBack: () => void;
  onMakeDraw: () => Promise<ChangeOutcome>;
  onEdit: (from: Tournament, edit: TournamentEdit) => Promise<ChangeOutcome>;
  onSaveResult: (matchIndex: number, result: BracketMatch["result"]) => Promise<ChangeOutcome>;
  onRename: (line: number, name: string) => Promise<ChangeOutcome>;
  onDelete: () => void;
}

const STATUS: Record<Phase, { label: string; className: string }> = {
  live: { label: "Live", className: "bg-red-600 text-white" },
  upcoming: { label: "Upcoming", className: "bg-muted" },
  results: { label: "Complete", className: "bg-muted" },
};

function Details({ tournament, isSaving, onBack, onMakeDraw, onEdit, onSaveResult, onRename, onDelete }: DetailsProps) {
  const { toast } = useToast();
  const [selected, setSelected] = useState<{ round: BracketRound; match: BracketMatch } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  const isDrawn = tournament.status !== "upcoming";
  const drawnPlayers = (tournament.rounds[0]?.matches ?? [])
    .flatMap((match) => [match.top, match.bottom])
    .filter((name) => name !== null);
  const status = STATUS[phaseOf(tournament, new Date())];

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
            <span className="sr-only">Starts: </span>
            {formatStart(tournament.startsAt)}
          </li>
          <li className="flex items-center gap-1.5">
            <User className="h-4 w-4" aria-hidden />
            Run by {tournament.creatorName}
          </li>
          <li>{tournament.playerCount} players</li>
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <span className={`rounded-full px-3 py-1 text-sm font-semibold ${status.className}`}>{status.label}</span>
          <Button variant="outline" onClick={share} className="ml-auto h-11">
            <Share2 className="mr-2 h-5 w-5" />
            Share
          </Button>
        </div>
        {tournament.isCreator && (
          <TournamentManagePanel
            tournament={tournament}
            isSaving={isSaving}
            onMakeDraw={onMakeDraw}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        )}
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

      {isDrawn ? (
        <TournamentBracket
          rounds={tournament.rounds}
          onSelectMatch={tournament.isCreator ? (round, match) => setSelected({ round, match }) : undefined}
        />
      ) : (
        <TournamentSummary tournament={tournament} />
      )}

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
          others={drawnPlayers.filter((player) => player !== renaming)}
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
    </TournamentScreen>
  );
}
