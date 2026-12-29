"use client";

import { useId } from "react";
import { DateField, TeamSelect } from "@/components/fixture-fields";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { teamChoices } from "@/lib/fixtures";
import type { FreeWeekInputs } from "@/lib/free-weeks";
import { FREE_WEEK_DESCRIPTION_MAX_LENGTH, FREE_WEEK_TITLE_MAX_LENGTH, type Schedule, type Team } from "@/lib/league";

interface FreeWeekFieldsProps {
  value: FreeWeekInputs;
  onChange: (value: FreeWeekInputs) => void;
  /** The division's fixtures and other free weeks, which say who's playing, or free already. */
  others: Schedule;
  teams: readonly Team[];
  startDate: string;
  whoRef?: React.Ref<HTMLSelectElement>;
}

/** A free week's date, who it's for, and for everyone's, what's on (spec: leagues, D47). */
export default function FreeWeekFields({ value, onChange, others, teams, startDate, whoRef }: FreeWeekFieldsProps) {
  const id = useId();
  const isFree = (team: Team) =>
    others.freeWeeks.some((week) => week.kind === "team" && week.teamId === team.teamId && week.date === value.date);
  return (
    <div className="space-y-2">
      <DateField label="Date" value={value.date} onChange={(date) => onChange({ ...value, date })} startDate={startDate} />
      <TeamSelect
        ref={whoRef}
        label="Who's free"
        none="Everyone"
        value={value.teamId}
        onChange={(teamId) => onChange({ ...value, teamId })}
        choices={teamChoices(
          teams.filter((team) => team.teamId === value.teamId || !isFree(team)),
          others.fixtures,
          value.date,
        )}
      />
      {value.teamId === "" && (
        <>
          <div className="space-y-1">
            <Label htmlFor={`${id}title`}>Title</Label>
            <Input
              id={`${id}title`}
              value={value.title}
              onChange={(event) => onChange({ ...value, title: event.target.value })}
              maxLength={FREE_WEEK_TITLE_MAX_LENGTH}
              placeholder="Christmas break"
              autoComplete="off"
              className="h-12 text-base"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${id}description`}>
              Description <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <textarea
              id={`${id}description`}
              value={value.description}
              onChange={(event) => onChange({ ...value, description: event.target.value })}
              maxLength={FREE_WEEK_DESCRIPTION_MAX_LENGTH}
              rows={2}
              className="block w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            />
          </div>
        </>
      )}
    </div>
  );
}
