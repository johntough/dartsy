"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { pairingLink, qrPath } from "@/lib/pairing-code";
import type { Board } from "@/lib/tournament";
import { createPairing } from "@/lib/tournament-requests";

/** A code lasts 2 minutes (D4). It's replaced 20 seconds before, so one that's just been scanned still works. */
export const RENEW_MS = 100_000;
/** How often to look whether the board has been paired. */
export const CHECK_MS = 5_000;

interface PairingQrSheetProps {
  tournamentId: string;
  /** The board as last loaded: its pairedAt changes once a device has used the code. */
  board: Board;
  /** Loads the tournament again, and so the board. */
  onRefresh: () => void;
  onClose: () => void;
}

/**
 * The QR code for a board's device to scan (spec: tournament-board-scoring, Pairing). Each code works once and for two
 * minutes, so a new one takes its place before then for as long as this is open. Says so once a device has paired.
 */
export default function PairingQrSheet({ tournamentId, board, onRefresh, onClose }: PairingQrSheetProps) {
  const [pairedBefore] = useState(board.pairedAt);
  const [pairing, setPairing] = useState<{ code: string; madeAt: number } | "loading" | "error">("loading");
  const isPaired = board.paired && board.pairedAt !== pairedBefore;
  const number = board.board;

  const makeCode = useCallback(
    () =>
      createPairing(tournamentId, number).then(
        (code) => setPairing({ code, madeAt: Date.now() }),
        (error) => {
          console.error("Couldn't make a pairing code", error);
          // Not left showing the old code, which may have run out.
          setPairing("error");
        },
      ),
    [tournamentId, number],
  );

  useEffect(() => {
    void makeCode();
  }, [makeCode]);

  const madeAt = typeof pairing === "object" ? pairing.madeAt : null;
  useEffect(() => {
    if (isPaired || madeAt === null) return;
    let isRenewing = false;
    const timer = setInterval(() => {
      // By the clock, not a timer of its own, so it's also noticed when a phone has been asleep.
      if (!isRenewing && Date.now() - madeAt >= RENEW_MS) {
        isRenewing = true;
        void makeCode();
      }
      onRefresh();
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, [isPaired, madeAt, makeCode, onRefresh]);

  const retry = () => {
    setPairing("loading");
    void makeCode();
  };

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-center text-2xl">
            {isPaired ? `Board ${number} is Paired` : `Pair Board ${number}`}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-center">
            {isPaired
              ? "The device is ready to score this board's matches."
              : "Scan this with the camera of the device that will score this board. It doesn't need to sign in."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex min-h-64 items-center justify-center">
          {isPaired ? (
            <CheckCircle2 className="h-24 w-24 text-green-700 dark:text-green-400" aria-hidden />
          ) : pairing === "loading" ? (
            <div role="status" aria-label="Making a code">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : pairing === "error" ? (
            <div className="flex flex-col items-center gap-4 text-center">
              <p className="text-lg">A code couldn&apos;t be made.</p>
              <Button variant="outline" onClick={retry} className="h-12 px-6 text-base">
                Try again
              </Button>
            </div>
          ) : (
            <QrCode link={pairingLink(window.location.origin, pairing.code)} label={`QR code to pair Board ${number}`} />
          )}
        </div>
        {!isPaired && pairedBefore !== null && (
          <p className="text-center text-sm text-muted-foreground">
            The device paired now carries on until another scans this.
          </p>
        )}
        <AlertDialogFooter>
          <Button variant={isPaired ? "default" : "outline"} className="h-12" onClick={onClose}>
            {isPaired ? "Done" : "Cancel"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Always black on white, whatever the theme: some scanners can't read it the other way round. */
function QrCode({ link, label }: { link: string; label: string }) {
  const { size, path } = qrPath(link);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges" className="w-full max-w-72 bg-white">
      <path d={path} fill="#000" />
    </svg>
  );
}
