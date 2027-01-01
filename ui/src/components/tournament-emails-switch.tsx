"use client";

import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

interface TournamentEmailsSwitchProps {
  isOn: boolean;
  onChange: (isOn: boolean) => Promise<void>;
}

/**
 * Whether the player is emailed about tournaments they register for (spec: tournament-registration, D29). Every one of
 * those emails links here, so it's saved straight away: someone stopping them shouldn't also have to save their profile.
 */
export default function TournamentEmailsSwitch({ isOn, onChange }: TournamentEmailsSwitchProps) {
  const [isSaving, setIsSaving] = useState(false);
  const change = async (next: boolean) => {
    setIsSaving(true);
    await onChange(next);
    setIsSaving(false);
  };
  return (
    <div className="mt-6 space-y-1 rounded-md border p-4 sm:mt-8">
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor="tournamentEmails" className="text-lg font-medium">
          Tournament emails
        </Label>
        <Switch
          id="tournamentEmails"
          checked={isOn}
          disabled={isSaving}
          onCheckedChange={(next) => void change(next)}
          aria-describedby="tournamentEmailsNote"
        />
      </div>
      <p id="tournamentEmailsNote" className="text-sm text-muted-foreground">
        When you register, get a place from the reserve list, or are taken off. Changes are saved straight away.
      </p>
    </div>
  );
}
