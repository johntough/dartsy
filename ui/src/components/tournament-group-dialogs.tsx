"use client";

import { useState } from "react";
import { Crosshair } from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { Seat } from "@/lib/tournament";
import { type BullTie, listed, tieKey } from "@/lib/tournament-groups";

/*
 * What those who run a tournament do about its groups (spec: group-tournaments, D15, D35-D37), besides its matches. Only
 * what tournament-service would accept is offered.
 */

interface BullPromptsProps {
  ties: readonly BullTie[];
  isSaving: boolean;
  onRecord: (tie: BullTie) => void;
}

/** "Nearest the bull needed" for each tie that's holding up the knockout (D35). */
export function BullPrompts({ ties, isSaving, onRecord }: BullPromptsProps) {
  return ties
    .filter(({ isDecided }) => !isDecided)
    .map((tie) => (
      <section key={tieKey(tie)} aria-label={`Nearest the bull in ${tie.name}`} className="space-y-3 rounded-md border-2 border-primary p-3">
        <p className="wrap-break-word">
          <span className="font-semibold">Nearest the bull needed in {tie.name}:</span> {listed(tie.players.map(({ name }) => name))}. The
          knockout can&apos;t be drawn until it&apos;s decided.
        </p>
        <Button className="h-12 w-full text-base sm:w-auto" onClick={() => onRecord(tie)} disabled={isSaving}>
          <Crosshair className="mr-2 h-5 w-5" />
          Record Nearest the Bull
        </Button>
      </section>
    ));
}

interface BullDialogProps {
  tie: BullTie;
  isSaving: boolean;
  /** Seats, nearest first. */
  onSave: (seats: number[]) => void;
  onClose: () => void;
}

/** The order players finished in, nearest first (D35). The last falls into place once the others are chosen. */
export function BullDialog({ tie, isSaving, onSave, onClose }: BullDialogProps) {
  const { players } = tie;
  const [chosen, setChosen] = useState<number[]>([]);
  const left = players.map(({ seat }) => seat).filter((seat) => !chosen.includes(seat));
  const order = left.length === 1 ? [...chosen, ...left] : chosen;
  const isPair = players.length === 2;
  // Choosing someone again takes them back out.
  const choose = (seat: number) => setChosen(chosen.includes(seat) ? chosen.filter((other) => other !== seat) : [...chosen, seat]);

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-center text-2xl">Nearest the Bull</AlertDialogTitle>
          <AlertDialogDescription className="text-center text-base">
            {tie.name}. {isPair ? "Select who was nearest." : "Select the players in order, nearest first."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2">
          {players.map(({ seat, name }) => {
            const place = order.indexOf(seat) + 1;
            return (
              <Button
                key={seat}
                variant={place === 1 ? "default" : "outline"}
                className="h-auto min-h-14 w-full justify-start gap-3 whitespace-normal py-2 text-left text-lg"
                aria-pressed={chosen.includes(seat)}
                disabled={isSaving}
                onClick={() => choose(seat)}
              >
                <span className="w-6 shrink-0 text-center font-bold tabular-nums">{place === 0 ? "–" : place}</span>
                <span className="min-w-0 wrap-anywhere">{name}</span>
              </Button>
            );
          })}
        </div>
        <AlertDialogFooter className="gap-2">
          <Button variant="outline" className="h-12" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button className="h-12" onClick={() => onSave(order)} disabled={isSaving || order.length < players.length}>
            {isSaving ? "Saving…" : "Save"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface RemovePlayerDialogProps {
  group: string;
  players: readonly (Seat & { isPlaying: boolean })[];
  isSaving: boolean;
  onRemove: (seat: number) => void;
  onClose: () => void;
}

/** Takes a player out of their group after the draw (D15): who, then whether it's meant, as it can't be undone. */
export function RemovePlayerDialog({ group, players, isSaving, onRemove, onClose }: RemovePlayerDialogProps) {
  const [seat, setSeat] = useState<number | null>(null);
  // Not if their match has started since, or they've been removed.
  const chosen = players.find((player) => player.seat === seat && !player.isPlaying);
  const isAnyonePlaying = players.some(({ isPlaying }) => isPlaying);

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-center text-2xl wrap-anywhere">
            {chosen === undefined ? "Remove which player?" : `Remove ${chosen.name}?`}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-center text-base">
            {chosen === undefined
              ? `${group}. For someone who can't carry on.`
              : "None of their matches will count, played or not, for them or anyone they played. This can't be undone."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {chosen === undefined && (
          <div className="space-y-2">
            {players.map((player) => (
              <Button
                key={player.seat}
                variant="outline"
                className="h-auto min-h-12 w-full flex-col gap-0 whitespace-normal py-2 text-base"
                disabled={isSaving || player.isPlaying}
                onClick={() => setSeat(player.seat)}
              >
                <span className="wrap-anywhere">{player.name}</span>
                {player.isPlaying && <span className="text-sm font-normal">Playing now</span>}
              </Button>
            ))}
            {isAnyonePlaying && (
              <p className="text-center text-sm text-muted-foreground">To remove someone who&apos;s playing, abandon their match first.</p>
            )}
          </div>
        )}
        <AlertDialogFooter className="gap-2">
          <Button variant="outline" className="h-12" onClick={chosen === undefined ? onClose : () => setSeat(null)} disabled={isSaving}>
            {chosen === undefined ? "Cancel" : "Back"}
          </Button>
          {chosen !== undefined && (
            <Button className="h-12 bg-red-700 text-white hover:bg-red-800" onClick={() => onRemove(chosen.seat)} disabled={isSaving}>
              Remove Player
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
