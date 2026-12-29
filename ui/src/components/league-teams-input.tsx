"use client";

import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import DivisionTabs from "@/components/division-tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DIVISION_NAME_MAX_LENGTH, divisionName } from "@/lib/division-names";
import { MAX_TEAMS, MIN_TEAMS, TEAM_NAME_MAX_LENGTH } from "@/lib/league";
import { addTeams, canMoveTo, type DivisionSetup, moveTeam, nameDivision, removeTeam } from "@/lib/league-setup";
import { NAME_INPUT_PROPS } from "@/lib/name-input";

interface LeagueTeamsInputProps {
  value: DivisionSetup;
  onChange: (value: DivisionSetup) => void;
}

/**
 * Each division's teams (spec: leagues, D5, D6, D9): typed one at a time or pasted as a list, and moved up or down a
 * division for promotion and relegation.
 */
export default function LeagueTeamsInput({ value, onChange }: LeagueTeamsInputProps) {
  const [chosen, setChosen] = useState(1);
  const [typed, setTyped] = useState("");
  const [refused, setRefused] = useState<string[]>([]);
  const [moved, setMoved] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);
  // Fewer divisions may have been chosen since.
  const division = Math.min(chosen, value.count);
  const index = division - 1;
  const teams = value.divisions[index]!;

  const add = (input: string) => {
    const result = addTeams(value, index, input);
    onChange(result.setup);
    setRefused(result.refused);
    setMoved("");
    if (result.refused.length === 0) setTyped("");
    // The keyboard stays up for the next name.
    nameInput.current?.focus();
  };

  const move = (team: string, to: number) => {
    onChange(moveTeam(value, index, to, team));
    setMoved(`${team} moved to ${divisionName(value.names, to + 1)}`);
  };

  return (
    <div className="space-y-4">
      <DivisionTabs
        count={value.count}
        names={value.names}
        division={division}
        onChange={(next) => {
          setChosen(next);
          setRefused([]);
          setMoved("");
        }}
      />
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          add(typed);
        }}
      >
        <Label htmlFor="teamName" className="sr-only">
          Team name
        </Label>
        <Input
          ref={nameInput}
          id="teamName"
          value={typed}
          placeholder="Team name"
          onChange={(event) => setTyped(event.target.value)}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData("text");
            if (/[\r\n\t]/.test(pasted)) {
              event.preventDefault();
              add(pasted);
            }
          }}
          {...NAME_INPUT_PROPS}
          maxLength={TEAM_NAME_MAX_LENGTH}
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
          {refused.map((problem, position) => (
            <li key={position}>{problem}</li>
          ))}
        </ul>
      )}
      <p className="text-muted-foreground" aria-live="polite">
        {moved !== "" && `${moved}. `}
        {teams.length} {teams.length === 1 ? "team" : "teams"} ({MIN_TEAMS}–{MAX_TEAMS}). Paste a list to add several at once.
      </p>
      {teams.length > 0 && (
        <ul className="divide-y rounded-md border" aria-label={`${divisionName(value.names, division)}'s teams`}>
          {teams.map((team) => (
            <li key={team} className="flex items-center gap-1 py-1 pl-3 pr-1">
              <span className="min-w-0 flex-1 py-1 text-lg wrap-break-word">{team}</span>
              {division > 1 && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 shrink-0"
                  aria-label={`Move ${team} up to ${divisionName(value.names, division - 1)}`}
                  disabled={!canMoveTo(value, index - 1)}
                  onClick={() => move(team, index - 1)}
                >
                  <ArrowUp className="h-5 w-5" />
                </Button>
              )}
              {division < value.count && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 shrink-0"
                  aria-label={`Move ${team} down to ${divisionName(value.names, division + 1)}`}
                  disabled={!canMoveTo(value, index + 1)}
                  onClick={() => move(team, index + 1)}
                >
                  <ArrowDown className="h-5 w-5" />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="h-11 w-11 shrink-0"
                aria-label={`Remove ${team}`}
                onClick={() => {
                  setMoved("");
                  onChange(removeTeam(value, index, team));
                }}
              >
                <X className="h-5 w-5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {value.count > 1 && (
        <div className="space-y-2">
          <Label htmlFor="divisionName">Division name (optional)</Label>
          <Input
            id="divisionName"
            value={value.names[index]}
            placeholder={`Division ${division}`}
            onChange={(event) => onChange(nameDivision(value, index, event.target.value))}
            maxLength={DIVISION_NAME_MAX_LENGTH}
            autoComplete="off"
            autoCapitalize="words"
            className="h-12 text-base"
          />
        </div>
      )}
    </div>
  );
}
