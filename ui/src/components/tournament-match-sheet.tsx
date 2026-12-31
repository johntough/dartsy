"use client";

import { useState } from "react";
import { BarChart3, Eye, ListRestart, LogIn, Move, Pause, Pencil, SquarePen, UserRoundPen, XCircle } from "lucide-react";
import TournamentResultDialog from "@/components/tournament-result-dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { ChangeOutcome } from "@/hooks/use-tournament";
import { type BracketMatch, type BracketRound, type Result, scoreText, type Tournament } from "@/lib/tournament";
import { type Destination, isLive, isWatchable, matchStatus } from "@/lib/tournament-boards";
import { hasMarkerChoice, markerChoices, markerText, matchLock, movesFor } from "@/lib/tournament-groups";
import { cn } from "@/lib/utils";

interface TournamentMatchSheetProps {
  tournament: Tournament;
  round: BracketRound;
  /** One with both its players. */
  match: BracketMatch;
  isSaving: boolean;
  onViewStats: () => void;
  onSaveResult: (result: Result | null) => Promise<ChangeOutcome>;
  onMove: (to: Destination) => Promise<ChangeOutcome>;
  /** Who marks it: a player's seat, or a volunteer (spec: group-tournaments, D45). */
  onChooseMarker: (marker: number | "volunteer") => Promise<ChangeOutcome>;
  onRename: (name: string) => void;
  /** Opens the match to watch it as it's played (spec: tournament-live-viewing, D15). */
  onWatch: () => void;
  /** Someone who isn't signed in has to log in first (spec: group-tournaments, D50). */
  isVisitor: boolean;
  onClose: () => void;
}

/**
 * A match of a tournament scored on boards (spec: tournament-board-scoring, D16), for those who run it: who's in it, how it
 * stands, and its stats if a board scored it. For someone who isn't signed in, it's a live match, with the way to log in and
 * watch it (spec: group-tournaments, D50). Whoever runs it can enter or correct its result, put it on hold or
 * back in the queue, move it to another board, and abandon it while it's being played. Only what's possible now is
 * offered; the match is the latest one loaded, so that changes while the sheet is open.
 */
export default function TournamentMatchSheet({
  tournament,
  round,
  match,
  isSaving,
  onViewStats,
  onSaveResult,
  onMove,
  onChooseMarker,
  onRename,
  onWatch,
  isVisitor,
  onClose,
}: TournamentMatchSheetProps) {
  const [panel, setPanel] = useState<"match" | "result" | "move" | "marker" | "abandon">("match");
  const lock = matchLock(tournament, match);
  const live = isLive(match);
  const canMove = match.state === "ready" && !live;
  const choices = canMove ? movesFor(tournament, match) : [];

  const move = async (to: Destination) => {
    if ((await onMove(to)) !== "failed") onClose();
  };
  const back = () => setPanel("match");
  const canChooseMarker = hasMarkerChoice(tournament, match);
  const chooseMarker = async (marker: number | "volunteer") => {
    if ((await onChooseMarker(marker)) !== "failed") back();
  };

  // A match that started, finished or was moved while this was open goes back to what can be done with it now.
  const isPossible = { match: true, result: lock === null, move: canMove, marker: canChooseMarker, abandon: live };
  if (!isPossible[panel]) setPanel("match");

  if (panel === "result") {
    return (
      <TournamentResultDialog
        round={round}
        match={match}
        isSaving={isSaving}
        onSave={async (result) => {
          if ((await onSaveResult(result)) !== "failed") onClose();
        }}
        onRename={onRename}
        onClose={back}
      />
    );
  }

  if (panel === "abandon") {
    return (
      <Frame title="Abandon this match?" description="Scores for this match will be lost. It goes on hold until you put it back in the queue." onClose={back}>
        <AlertDialogFooter className="gap-2">
          <Button variant="outline" className="h-12" onClick={back} disabled={isSaving}>
            Keep Playing
          </Button>
          <Button className="h-12 bg-red-700 text-white hover:bg-red-800" onClick={() => move("hold")} disabled={isSaving}>
            Abandon Match
          </Button>
        </AlertDialogFooter>
      </Frame>
    );
  }

  if (panel === "move") {
    return (
      <Frame title="Move to which board?" description={`${match.top} v ${match.bottom}`} onClose={back}>
        <div className="space-y-2">
          {choices.map(({ board, waiting, swaps }) => (
            <Button
              key={board}
              variant="outline"
              className="h-auto min-h-12 w-full flex-col gap-0 whitespace-normal py-2 text-base"
              disabled={isSaving}
              onClick={() => move({ board })}
            >
              Board {board}
              {waiting !== null && (
                <span className="text-sm font-normal text-muted-foreground">
                  {swaps ? "Swaps with" : "Back to the queue:"} {waiting.top} v {waiting.bottom}
                </span>
              )}
            </Button>
          ))}
        </div>
        <AlertDialogFooter>
          <Button variant="outline" className="h-12" onClick={back} disabled={isSaving}>
            Cancel
          </Button>
        </AlertDialogFooter>
      </Frame>
    );
  }

  if (panel === "marker") {
    return (
      <Frame title="Who's marking?" description={`${match.top} v ${match.bottom}`} onClose={back}>
        <div className="space-y-4">
          {match.marker?.kind !== "volunteer" && (
            <Button variant="outline" className="h-12 w-full text-base" disabled={isSaving} onClick={() => chooseMarker("volunteer")}>
              Volunteer
            </Button>
          )}
          {markerChoices(tournament, match).map(({ name, players }) => (
            <section key={name} aria-label={name}>
              <h3 className="mb-1 text-sm font-semibold text-muted-foreground">{name}</h3>
              <div className="grid grid-cols-2 gap-2">
                {players.map((player) => (
                  <Button
                    key={player.seat}
                    variant="outline"
                    className="h-auto min-h-12 whitespace-normal py-2 text-base"
                    disabled={isSaving}
                    onClick={() => chooseMarker(player.seat)}
                  >
                    <span className="min-w-0 wrap-anywhere">{player.name}</span>
                  </Button>
                ))}
              </div>
            </section>
          ))}
          <p className="text-center text-sm text-muted-foreground">Anyone playing or marking on a board isn&apos;t listed.</p>
        </div>
        <AlertDialogFooter>
          <Button variant="outline" className="h-12" onClick={back} disabled={isSaving}>
            Cancel
          </Button>
        </AlertDialogFooter>
      </Frame>
    );
  }

  const marker = match.state === "ready" ? markerText(match.marker) : null;
  const score = match.result ?? (match.schedule?.state === "live" ? match.schedule.legs : undefined);
  return (
    <Frame title={round.name} description={`Best of ${round.bestOf}`} onClose={onClose}>
      <ul className="divide-y rounded-md border" aria-label="Players">
        {(["top", "bottom"] as const).map((side) => (
          <li
            key={side}
            className={cn(
              "flex min-h-14 items-center gap-2 px-3 text-xl",
              match.winner === side && "bg-primary font-semibold text-primary-foreground",
            )}
          >
            <span className="min-w-0 truncate">{match[side]}</span>
            {tournament.manage !== null && (
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10 shrink-0"
                aria-label={`Rename ${match[side]}`}
                onClick={() => onRename(match[side]!)}
              >
                <Pencil className="h-5 w-5" />
              </Button>
            )}
            {score && <span className="ml-auto font-mono text-2xl font-bold">{scoreText(score, side)}</span>}
          </li>
        ))}
      </ul>
      <p className="text-center text-muted-foreground" role="status">
        {match.corrected && match.state === "played"
          ? "Result corrected by the organiser"
          : (matchStatus(match) ?? (match.state === "ready" ? "Waiting for a free board" : "Finished"))}
      </p>

      {marker !== null && <p className="text-center wrap-break-word">{marker}</p>}

      <div className="space-y-2">
        {isWatchable(tournament, match) && (
          <Action icon={isVisitor ? LogIn : Eye} onClick={onWatch} disabled={false} primary>
            {isVisitor ? "Log in to Watch Live" : "Watch Live"}
          </Action>
        )}
        {match.hasStats && (
          <Action icon={BarChart3} onClick={onViewStats} disabled={false} primary>
            View Stats
          </Action>
        )}
        {tournament.manage !== null && (
          <>
            {lock === null && (
              <Action icon={SquarePen} onClick={() => setPanel("result")} disabled={isSaving}>
                {match.state === "played" ? "Change Result" : "Enter Result"}
              </Action>
            )}
            {lock === "nextLive" && (
              <p className="text-center text-sm text-muted-foreground">
                The result can&apos;t be changed while the winner&apos;s next match is being played.
              </p>
            )}
            {lock === "knockoutStarted" && (
              <p className="text-center text-sm text-muted-foreground">Group results can&apos;t be changed once the knockout has started.</p>
            )}
            {canChooseMarker && (
              <Action icon={UserRoundPen} onClick={() => setPanel("marker")} disabled={isSaving}>
                {match.marker?.kind === "player" || match.marker?.kind === "volunteer" ? "Change Marker" : "Choose a Marker"}
              </Action>
            )}
            {choices.length > 0 && (
              <Action icon={Move} onClick={() => setPanel("move")} disabled={isSaving}>
                Move to Another Board
              </Action>
            )}
            {canMove && match.schedule?.state !== "held" && (
              <Action icon={Pause} onClick={() => move("hold")} disabled={isSaving}>
                Put on Hold
              </Action>
            )}
            {match.schedule?.state === "held" && (
              <Action icon={ListRestart} onClick={() => move("queue")} disabled={isSaving}>
                Put Back in the Queue
              </Action>
            )}
            {live && (
              <Action icon={XCircle} onClick={() => setPanel("abandon")} disabled={isSaving} className="text-red-700 dark:text-red-300">
                Abandon Match
              </Action>
            )}
          </>
        )}
      </div>
      <AlertDialogFooter>
        <Button variant="outline" className="h-12" onClick={onClose}>
          Close
        </Button>
      </AlertDialogFooter>
    </Frame>
  );
}

interface FrameProps {
  title: string;
  description: string;
  onClose: () => void;
  children: React.ReactNode;
}

function Frame({ title, description, onClose, children }: FrameProps) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      {/* One column no wider than the sheet, however long a name is. */}
      <AlertDialogContent className="grid-cols-1">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-center text-2xl">{title}</AlertDialogTitle>
          <AlertDialogDescription className="text-center">{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface ActionProps {
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  disabled: boolean;
  primary?: boolean;
  className?: string;
  children: React.ReactNode;
}

function Action({ icon: Icon, onClick, disabled, primary = false, className, children }: ActionProps) {
  return (
    <Button
      variant={primary ? "default" : "outline"}
      className={cn("h-12 w-full text-base", className)}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon className="mr-2 h-5 w-5" />
      {children}
    </Button>
  );
}
