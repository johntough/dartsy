"use client";

import { ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { dateProblem, teamChoices } from "@/lib/fixtures";
import type { Fixture, Team } from "@/lib/league";

/** A fixture being added or changed: each empty until it's chosen. */
export type FixtureInputs = Omit<Fixture, "fixtureId">;

/** The away team of a free week: what's chosen in its place (D47). */
export const FREE_WEEK_SIDE = "free";

/** Whether it's a fixture yet: a date it can have, and two different teams. */
export const isFixture = ({ date, homeId, awayId }: FixtureInputs, startDate: string) =>
  dateProblem(date, startDate) === null && homeId !== "" && awayId !== "" && homeId !== awayId;

interface FixtureFieldsProps {
  value: FixtureInputs;
  onChange: (value: FixtureInputs) => void;
  /** The division's other fixtures, which say who's already playing. */
  others: readonly Fixture[];
  teams: readonly Team[];
  startDate: string;
  /** Only the date: all that can change once a season is live. */
  dateOnly?: boolean;
  /** Whether the home team can have a free week instead of an opponent (FREE_WEEK_SIDE). */
  canBeFree?: boolean;
  homeRef?: React.Ref<HTMLSelectElement>;
}

/** A fixture's date, home team and away team (spec: leagues, D18): the device's own pickers, being the quickest to use. */
export default function FixtureFields({ value, onChange, others, teams, startDate, dateOnly = false, canBeFree = false, homeRef }: FixtureFieldsProps) {
  const select = (label: string, side: "homeId" | "awayId", other: "homeId" | "awayId", ref?: React.Ref<HTMLSelectElement>) => (
    <TeamSelect
      ref={ref}
      label={label}
      value={value[side]}
      canBeFree={canBeFree && side === "awayId"}
      onChange={(teamId) => onChange({ ...value, [side]: teamId })}
      // A team can't play itself.
      choices={teamChoices(
        teams.filter((team) => team.teamId !== value[other]),
        others,
        value.date,
      )}
    />
  );
  return (
    <div className="space-y-2">
      <DateField label="Date" value={value.date} onChange={(date) => onChange({ ...value, date })} startDate={startDate} />
      {!dateOnly && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
          {select("Home team", "homeId", "awayId", homeRef)}
          <span className="text-muted-foreground">v</span>
          {select("Away team", "awayId", "homeId")}
        </div>
      )}
    </div>
  );
}

/** A date for a fixture, saying what's wrong with one that's too far away. */
export function DateField({ label, value, onChange, startDate }: { label: string; value: string; onChange: (date: string) => void; startDate: string }) {
  const problem = value === "" ? null : dateProblem(value, startDate);
  return (
    <div className="space-y-1">
      <Input
        type="date"
        aria-label={label}
        aria-invalid={problem !== null}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-12 min-w-0 appearance-none text-base"
      />
      {problem !== null && (
        <p aria-live="polite" className="text-sm text-red-700 dark:text-red-300">
          {problem}
        </p>
      )}
    </div>
  );
}

interface TeamSelectProps {
  label: string;
  value: string;
  onChange: (teamId: string) => void;
  choices: { free: Team[]; playing: Team[] };
  canBeFree?: boolean;
  ref?: React.Ref<HTMLSelectElement>;
}

export function TeamSelect({ label, value, onChange, choices, canBeFree = false, ref }: TeamSelectProps) {
  const options = (teams: Team[]) =>
    teams.map((team) => (
      <option key={team.teamId} value={team.teamId}>
        {team.name}
      </option>
    ));
  return (
    <Picker ref={ref} label={label} value={value} onChange={onChange}>
      <option value="">{label.split(" ")[0]}</option>
      {canBeFree && <option value={FREE_WEEK_SIDE}>Free week</option>}
      {options(choices.free)}
      {choices.playing.length > 0 && <optgroup label="Already playing that day">{options(choices.playing)}</optgroup>}
    </Picker>
  );
}

interface PickerProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  ref?: React.Ref<HTMLSelectElement>;
  /** Its options. */
  children: React.ReactNode;
}

/** The device's own picker. */
export function Picker({ label, value, onChange, disabled, ref, children }: PickerProps) {
  return (
    <div className="relative">
      <select
        ref={ref}
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="h-12 w-full appearance-none truncate rounded-md border border-input bg-background pl-3 pr-8 text-base focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background"
      >
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-4 h-4 w-4 text-muted-foreground" />
    </div>
  );
}
