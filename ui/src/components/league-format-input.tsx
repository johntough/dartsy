"use client";

import { useState } from "react";
import DivisionTabs from "@/components/division-tabs";
import LeagueRulesInput from "@/components/league-rules-input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { DivisionNames } from "@/lib/division-names";
import { type FormatSetup, withRules } from "@/lib/league-setup";

interface LeagueFormatInputProps {
  /** How many divisions there are, and their names. */
  count: number;
  names: DivisionNames;
  value: FormatSetup;
  onChange: (value: FormatSetup) => void;
}

/** The match format and points: the same for every division, or, with the switch off, each division's own (spec: leagues, D53). */
export default function LeagueFormatInput({ count, names, value, onChange }: LeagueFormatInputProps) {
  const [chosen, setChosen] = useState(1);
  const isSame = value.isSame || count === 1;
  // Fewer divisions may have been chosen since.
  const division = isSame ? 1 : Math.min(chosen, count);
  return (
    <div className="space-y-6">
      {count > 1 && (
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="sameFormat" className="text-lg">
            Same format for all divisions
          </Label>
          <Switch id="sameFormat" checked={value.isSame} onCheckedChange={(next) => onChange({ ...value, isSame: next })} />
        </div>
      )}
      {!isSame && <DivisionTabs count={count} names={names} label="Division's format" division={division} onChange={setChosen} />}
      <LeagueRulesInput value={value.each[division - 1]!} onChange={(rules) => onChange(withRules(value, division - 1, rules))} />
    </div>
  );
}
