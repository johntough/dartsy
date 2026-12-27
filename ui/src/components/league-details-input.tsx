"use client";

import type { ReactNode } from "react";
import { Check } from "lucide-react";
import Choice from "@/components/choice";
import PlayerNamesNote from "@/components/player-names-note";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { IsFree } from "@/hooks/use-address-check";
import { ADDRESS_MAX_LENGTH, DESCRIPTION_MAX_LENGTH, LEAGUE_NAME_MAX_LENGTH, MAX_DIVISIONS } from "@/lib/league";
import { addressProblem, suggestAddress, typedAddress } from "@/lib/league-setup";

export interface LeagueDetails {
  name: string;
  /** Null until the creator types one: it's then suggested from the name. */
  address: string | null;
  description: string;
  isPublic: boolean;
}

export const addressOf = ({ name, address }: LeagueDetails) => address ?? suggestAddress(name);

interface LeagueDetailsInputProps {
  value: LeagueDetails;
  onChange: (value: LeagueDetails) => void;
  isFree: IsFree;
  /** Between the description and who can see it: a new league's number of divisions. */
  children?: ReactNode;
}

/** A league's name, address, description and who can see it (spec: leagues, D5, D31, D34). */
export default function LeagueDetailsInput({ value, onChange, isFree, children }: LeagueDetailsInputProps) {
  const address = addressOf(value);
  // Nothing's wrong with an empty one until it's been typed in.
  const problem = isFree === false ? "That address is taken" : address === "" && value.address === null ? null : addressProblem(address);
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Label htmlFor="leagueName" className="text-lg">
          League name
        </Label>
        <Input
          id="leagueName"
          value={value.name}
          onChange={(event) => onChange({ ...value, name: event.target.value })}
          maxLength={LEAGUE_NAME_MAX_LENGTH}
          autoComplete="off"
          autoCapitalize="words"
          className="h-14 text-xl"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="leagueAddress" className="text-lg">
          Web address
        </Label>
        <div className="flex h-12 items-center rounded-md border border-input bg-background px-3 text-base focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background">
          <span id="addressStart" className="shrink-0 text-muted-foreground">
            dartsy.co.uk/leagues/
          </span>
          <input
            id="leagueAddress"
            value={address}
            onChange={(event) => onChange({ ...value, address: typedAddress(event.target.value) })}
            maxLength={ADDRESS_MAX_LENGTH}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={problem !== null}
            aria-describedby="addressStart addressNote"
            className="h-full min-w-0 flex-1 bg-transparent font-semibold outline-hidden"
          />
          {isFree === true && <Check aria-hidden className="ml-2 h-5 w-5 shrink-0 text-green-700 dark:text-green-400" />}
        </div>
        <p id="addressNote" aria-live="polite" className={problem === null ? "sr-only" : "text-sm text-red-700 dark:text-red-300"}>
          {problem ?? (isFree === true ? "That address is free" : "")}
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="leagueDescription" className="text-lg">
          Description <span className="text-sm font-normal text-muted-foreground">(optional)</span>
        </Label>
        <textarea
          id="leagueDescription"
          value={value.description}
          onChange={(event) => onChange({ ...value, description: event.target.value })}
          maxLength={DESCRIPTION_MAX_LENGTH}
          rows={3}
          className="block w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        />
      </div>
      {children}
      <div className="space-y-2 rounded-md border p-4">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="isPublic" className="text-lg">
            Anyone with the link can view
          </Label>
          <Switch
            id="isPublic"
            checked={value.isPublic}
            onCheckedChange={(isPublic) => onChange({ ...value, isPublic })}
            aria-describedby="isPublicNote"
          />
        </div>
        <p id="isPublicNote" className="text-sm text-muted-foreground">
          {value.isPublic
            ? "Anyone can see this league, including players' names. Turn this off to show it only to signed-in Dartsy players."
            : "Only signed-in Dartsy players can see this league."}
        </p>
      </div>
      <PlayerNamesNote />
    </div>
  );
}

const COUNTS = Array.from({ length: MAX_DIVISIONS }, (_, index) => String(index + 1));

export function DivisionCount({ value, onChange }: { value: number; onChange: (count: number) => void }) {
  return (
    <div className="space-y-2">
      <span className="text-lg font-medium">Divisions</span>
      <Choice label="Divisions" options={COUNTS} value={String(value)} onChange={(count) => onChange(Number(count))} className="grid-cols-5" />
    </div>
  );
}
