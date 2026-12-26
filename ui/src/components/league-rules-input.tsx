"use client";

import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { MAX_BEST_OF, MAX_WIN_POINTS } from "@/lib/league";
import { canDraw, formatText, type RulesSetup, withWin } from "@/lib/league-setup";

interface LeagueRulesInputProps {
  value: RulesSetup;
  onChange: (value: RulesSetup) => void;
}

/** The match format and points (spec: leagues, D7, D8). Points for a draw only when there can be one. */
export default function LeagueRulesInput({ value, onChange }: LeagueRulesInputProps) {
  return (
    <div className="space-y-8">
      <div className="space-y-6 text-center">
        <div className="space-y-2">
          <h2 className="text-xl font-medium">Best of</h2>
          <p className="text-7xl font-bold text-primary">{value.bestOf}</p>
          <p className="text-muted-foreground">{formatText(value.bestOf)}</p>
        </div>
        <Slider
          aria-label="Best of"
          value={[value.bestOf]}
          min={1}
          max={MAX_BEST_OF}
          step={1}
          onValueChange={([bestOf]) => onChange({ ...value, bestOf: bestOf! })}
          className="h-8"
        />
      </div>
      <section aria-labelledby="points" className="space-y-3 rounded-md border p-4">
        <h2 id="points" className="text-lg font-medium">
          Points
        </h2>
        <Points label="Win" value={value.win} min={1} max={MAX_WIN_POINTS} onChange={(win) => onChange(withWin(value, win))} />
        {canDraw(value.bestOf) && (
          <Points label="Draw" value={value.draw} min={0} max={value.win} onChange={(draw) => onChange({ ...value, draw })} />
        )}
        <div className="flex items-center justify-between text-lg text-muted-foreground">
          <span>Loss</span>
          <span className="w-40 text-center text-3xl font-bold">0</span>
        </div>
      </section>
    </div>
  );
}

function Points({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  const step = "h-12 w-12 shrink-0";
  return (
    <div className="flex items-center justify-between text-lg">
      <span>{label}</span>
      <div className="flex w-40 items-center justify-between">
        <Button variant="outline" size="icon" className={step} aria-label={`One point fewer for a ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
          <Minus />
        </Button>
        <span className="text-3xl font-bold" aria-live="polite">
          <span className="sr-only">{label}: </span>
          {value}
        </span>
        <Button variant="outline" size="icon" className={step} aria-label={`One point more for a ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
          <Plus />
        </Button>
      </div>
    </div>
  );
}
