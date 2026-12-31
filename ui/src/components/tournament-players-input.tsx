"use client";

import { useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import PlayerNamesNote from "@/components/player-names-note";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NAME_INPUT_PROPS } from "@/lib/name-input";
import { MAX_PLAYERS, MIN_PLAYERS } from "@/lib/tournament";
import { type AddedNames, addNames } from "@/lib/tournament-names";

interface TournamentPlayersInputProps {
  players: string[];
  onChange: (players: string[]) => void;
  /** The fewest and most there can be: a knockout's, unless it has groups. */
  min?: number;
  max?: number;
  /** Whether anyone at all will be able to see them (spec: group-tournaments, D32). */
  isPublic?: boolean;
}

/** A tournament's players before the draw (spec: tournaments, D3, D4): typed one at a time or pasted as a list. */
export default function TournamentPlayersInput({
  players,
  onChange,
  min = MIN_PLAYERS,
  max = MAX_PLAYERS,
  isPublic = false,
}: TournamentPlayersInputProps) {
  const [typed, setTyped] = useState("");
  const [refused, setRefused] = useState<AddedNames["refused"]>([]);
  const nameInput = useRef<HTMLInputElement>(null);

  const add = (input: string) => {
    const result = addNames(players, input, max);
    onChange(result.names);
    setRefused(result.refused);
    if (result.refused.length === 0) setTyped("");
    // The keyboard stays up for the next name (D4).
    nameInput.current?.focus();
  };

  return (
    <div className="space-y-4">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          add(typed);
        }}
      >
        <Label htmlFor="playerName" className="sr-only">
          Player name
        </Label>
        <Input
          ref={nameInput}
          id="playerName"
          value={typed}
          placeholder="Player name"
          onChange={(event) => setTyped(event.target.value)}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData("text");
            if (/[\r\n\t]/.test(pasted)) {
              event.preventDefault();
              add(pasted);
            }
          }}
          {...NAME_INPUT_PROPS}
          enterKeyHint="enter"
          className="h-14 text-xl"
        />
        <Button type="submit" className="h-14 shrink-0 px-5 text-lg" disabled={typed.trim() === ""}>
          <Plus className="mr-1 h-5 w-5" />
          Add
        </Button>
      </form>
      {refused.length > 0 && (
        <ul className="space-y-1 text-sm text-red-700 dark:text-red-300" aria-live="polite">
          {refused.map(({ name, problem }) => (
            <li key={name}>{problem}</li>
          ))}
        </ul>
      )}
      <p className="text-muted-foreground" aria-live="polite">
        {players.length} {players.length === 1 ? "player" : "players"} ({min}–{max}). Paste a list to add
        several at once.
      </p>
      {players.length > max && (
        <p className="text-sm text-red-700 dark:text-red-300" role="status">
          That&apos;s {players.length - max} too many. Remove some players, or raise the maximum.
        </p>
      )}
      {isPublic && (
        <p className="text-sm font-medium">Players&apos; names will be public. A first name and initial is enough, such as Ann B.</p>
      )}
      <PlayerNamesNote />
      <ul className="divide-y rounded-md border" aria-label="Players">
        {[...players].reverse().map((player) => (
          <li key={player} className="flex items-center justify-between gap-2 px-3 py-1">
            <span className="truncate text-lg">{player}</span>
            <Button
              variant="ghost"
              size="icon"
              className="h-11 w-11 shrink-0"
              aria-label={`Remove ${player}`}
              onClick={() => onChange(players.filter((other) => other !== player))}
            >
              <X className="h-5 w-5" />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
