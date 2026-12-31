"use client";

import { useState } from "react";
import { Minus, Plus, QrCode } from "lucide-react";
import PairingQrSheet from "@/components/pairing-qr-sheet";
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
import { type Board, MAX_BOARDS, type Tournament } from "@/lib/tournament";
import { isLive, lastSeenText, matchOnBoard } from "@/lib/tournament-boards";
import { allRounds, areGroupsPlayed } from "@/lib/tournament-groups";

interface TournamentBoardsPanelProps {
  tournament: Tournament;
  /** The same tournament's, which only its creator is sent. */
  boards: Board[];
  boardCount: number;
  isSaving: boolean;
  onSetBoardCount: (boardCount: number) => void;
  onUnpair: (board: number) => void;
  onRefresh: () => void;
}

/**
 * A scored tournament's boards, for its organiser (spec: tournament-board-scoring, D17): how many there are, and for
 * each its device, when it was last in touch, and its match.
 */
export default function TournamentBoardsPanel({
  tournament,
  boards,
  boardCount,
  isSaving,
  onSetBoardCount,
  onUnpair,
  onRefresh,
}: TournamentBoardsPanelProps) {
  const [pairing, setPairing] = useState<number | null>(null);
  const [unpairing, setUnpairing] = useState<number | null>(null);
  const boardToPair = boards.find(({ board }) => board === pairing);
  // Each group has its own board until they've all been played (spec: group-tournaments, D20).
  const isFixed = tournament.groupStage !== undefined && (tournament.status === "upcoming" || !areGroupsPlayed(tournament));
  const now = new Date();

  return (
    <section aria-labelledby="boardsPanel" className="mt-4 border-t pt-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 id="boardsPanel" className="font-semibold">
          Boards
        </h3>
        <div className="flex items-center gap-2" role="group" aria-label="Number of boards">
          <Button
            variant="outline"
            size="icon"
            className="h-11 w-11"
            aria-label="One board fewer"
            disabled={isSaving || isFixed || boardCount === 1}
            onClick={() => onSetBoardCount(boardCount - 1)}
          >
            <Minus className="h-5 w-5" />
          </Button>
          <output className="w-8 text-center text-2xl font-bold tabular-nums" aria-label="Number of boards">
            {boardCount}
          </output>
          <Button
            variant="outline"
            size="icon"
            className="h-11 w-11"
            aria-label="One board more"
            disabled={isSaving || isFixed || boardCount === MAX_BOARDS}
            onClick={() => onSetBoardCount(boardCount + 1)}
          >
            <Plus className="h-5 w-5" />
          </Button>
        </div>
      </div>
      {isFixed && <p className="mb-2 text-sm text-muted-foreground">One for each group, until every group match has been played.</p>}
      <ul className="grid gap-2 lg:grid-cols-2" aria-label="Boards">
        {boards.map(({ board, paired, lastSeenAt }) => {
          const match = matchOnBoard(allRounds(tournament), board);
          return (
            <li key={board} className="flex flex-wrap items-center gap-2 rounded-md border p-3" aria-label={`Board ${board}`}>
              <div className="min-w-40 flex-1">
                <p className="font-semibold">Board {board}</p>
                <p className="text-sm text-muted-foreground">
                  {paired && lastSeenAt !== null ? `Paired. ${lastSeenText(lastSeenAt, now)}` : "Not paired"}
                </p>
                {match !== undefined && (
                  <p className="text-sm">
                    {isLive(match) ? "Playing" : "Next"}: {match.top} v {match.bottom}
                  </p>
                )}
                {board > boardCount && <p className="text-sm">Closes after this match</p>}
              </div>
              <div className="flex gap-2">
                <Button
                  variant={paired ? "outline" : "default"}
                  className="h-11"
                  disabled={isSaving}
                  aria-label={`${paired ? "Re-pair" : "Pair"} Board ${board}`}
                  onClick={() => setPairing(board)}
                >
                  <QrCode className="mr-2 h-5 w-5" />
                  {paired ? "Re-pair" : "Pair"}
                </Button>
                {paired && (
                  <Button
                    variant="outline"
                    className="h-11"
                    disabled={isSaving}
                    aria-label={`Unpair Board ${board}`}
                    onClick={() => setUnpairing(board)}
                  >
                    Unpair
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {boardToPair !== undefined && (
        <PairingQrSheet
          key={boardToPair.board}
          tournamentId={tournament.tournamentId}
          board={boardToPair}
          onRefresh={onRefresh}
          onClose={() => setPairing(null)}
        />
      )}

      <AlertDialog open={unpairing !== null} onOpenChange={(open) => !open && setUnpairing(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unpair Board {unpairing}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its device can&apos;t score any more, and loses any leg it&apos;s in the middle of. Finished legs are kept,
              and you can pair it or another device at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-12">Keep It</AlertDialogCancel>
            <AlertDialogAction className="h-12" onClick={() => onUnpair(unpairing!)}>
              Unpair
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
