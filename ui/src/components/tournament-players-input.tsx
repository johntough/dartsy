"use client";

import { X } from "lucide-react";
import PlayerNameForm from "@/components/player-name-form";
import { Button } from "@/components/ui/button";
import { playersText } from "@/lib/tournament";
import { addNames } from "@/lib/tournament-names";

interface TournamentPlayersInputProps {
  players: string[];
  onChange: (players: string[]) => void;
  /** The fewest the draw can be made with, and the most there can be. */
  min: number;
  max: number;
  /** Whether anyone at all will be able to see them (spec: group-tournaments, D32). */
  isPublic: boolean;
}

/** A new tournament's players, as many as are known (spec: tournaments, D3, D4; tournament-registration). */
export default function TournamentPlayersInput({ players, onChange, min, max, isPublic }: TournamentPlayersInputProps) {
  const add = (input: string) => {
    const { names, refused } = addNames(players, input, max);
    onChange(names);
    return { refused };
  };

  return (
    <div className="space-y-4">
      <p>Add the players you know of. You can add more, or remove them, until the draw is made.</p>
      <PlayerNameForm onAdd={add} isPublic={isPublic}>
        <p className="text-muted-foreground" aria-live="polite">
          {playersText(players.length)}, of up to {max}. The draw needs at least {min}. Paste a list to add several at once.
        </p>
        {players.length > max && (
          <p className="text-sm text-red-700 dark:text-red-300" role="status">
            That&apos;s {players.length - max} too many. Remove some players, or raise the maximum.
          </p>
        )}
      </PlayerNameForm>
      {players.length > 0 && (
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
      )}
    </div>
  );
}
