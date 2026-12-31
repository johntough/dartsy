"use client";

import { useState } from "react";
import { Play } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { BoardCalls, BoardMatch } from "@/lib/board-device";
import { markerText } from "@/lib/tournament-groups";

interface BoardNextMatchProps {
  match: BoardMatch;
  /** Who marks it, and what's after it, in a tournament with groups (spec: group-tournaments, D46). */
  calls: BoardCalls;
  isStarting: boolean;
  onStart: (firstThrower: "top" | "bottom") => void;
}

/** The match a board has next. Starting it asks who throws first, as that's settled at the board. */
export default function BoardNextMatch({ match, calls, isStarting, onStart }: BoardNextMatchProps) {
  const [isAsking, setIsAsking] = useState(false);
  const marker = markerText(calls.marker);
  const nextMarker = markerText(calls.upNext?.marker);
  const { top, bottom, round, bestOf, startingScore } = match;

  return (
    <>
      <h1 className="w-full space-y-1 break-words text-4xl font-bold sm:text-5xl">
        <span className="block">{top}</span>
        <span className="block text-2xl font-normal text-muted-foreground">v</span>
        <span className="block">{bottom}</span>
      </h1>
      <p className="text-xl text-muted-foreground">
        {round} · Best of {bestOf} · {startingScore}
      </p>
      {marker !== null && <p className="w-full break-words text-xl font-semibold">{marker}</p>}
      <Button onClick={() => setIsAsking(true)} className="mt-4 h-16 px-10 text-xl">
        <Play className="mr-2 h-6 w-6" />
        Start Match
      </Button>
      {calls.upNext != null && (
        <p className="mt-4 w-full break-words text-lg text-muted-foreground">
          After this: {calls.upNext.top} v {calls.upNext.bottom}
          {nextMarker !== null && `. ${nextMarker}`}
        </p>
      )}
      <AlertDialog open={isAsking} onOpenChange={setIsAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Who throws first?</AlertDialogTitle>
            <AlertDialogDescription>The match starts once you choose.</AlertDialogDescription>
          </AlertDialogHeader>
          {([["top", top], ["bottom", bottom]] as const).map(([side, name]) => (
            <Button key={side} disabled={isStarting} onClick={() => onStart(side)} className="h-auto min-h-14 whitespace-normal break-words py-3 text-lg">
              {name}
            </Button>
          ))}
          <AlertDialogCancel disabled={isStarting} className="h-12">
            Cancel
          </AlertDialogCancel>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
