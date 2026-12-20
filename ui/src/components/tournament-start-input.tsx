"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { dateLimits, type StartInputs } from "@/lib/tournament-time";

interface TournamentStartInputProps {
  value: StartInputs;
  onChange: (value: StartInputs) => void;
  /** What's wrong with the date, shown under it. */
  problem: string | null;
}

/**
 * When a tournament starts: a date and a time, both needed, in the device's own pickers and time zone (spec:
 * tournament-board-scoring, D27).
 */
export default function TournamentStartInput({ value, onChange, problem }: TournamentStartInputProps) {
  const { min, max } = dateLimits(new Date());
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0 space-y-2">
          <Label htmlFor="startDate" className="text-lg">
            Date
          </Label>
          <Input
            id="startDate"
            type="date"
            required
            min={min}
            max={max}
            value={value.date}
            onChange={(event) => onChange({ ...value, date: event.target.value })}
            aria-invalid={problem !== null}
            aria-describedby={problem === null ? undefined : "startProblem"}
            className="h-14 min-w-0 appearance-none text-lg"
          />
        </div>
        <div className="min-w-0 space-y-2">
          <Label htmlFor="startTime" className="text-lg">
            Time
          </Label>
          <Input
            id="startTime"
            type="time"
            required
            value={value.time}
            onChange={(event) => onChange({ ...value, time: event.target.value })}
            className="h-14 min-w-0 appearance-none text-lg"
          />
        </div>
      </div>
      {problem !== null && (
        <p id="startProblem" className="text-sm text-red-700 dark:text-red-300" aria-live="polite">
          {problem}
        </p>
      )}
    </div>
  );
}
