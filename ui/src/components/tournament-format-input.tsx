"use client";

import Choice from "@/components/choice";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { type Format, STARTING_SCORES } from "@/lib/tournament";

const DEFAULT_BEST_OF = 5;

/** Both kinds of format as chosen, so that switching between them loses neither. */
export interface FormatInputs {
  keepFormat: boolean;
  bestOf: number;
  rounds: Omit<Extract<Format, { kind: "byRound" }>, "kind">;
}

export const DEFAULT_FORMAT: FormatInputs = {
  keepFormat: true,
  bestOf: DEFAULT_BEST_OF,
  rounds: { earlierRounds: 3, quarterFinal: 5, semiFinal: 7, final: 9 },
};

export function toFormat({ keepFormat, bestOf, rounds }: FormatInputs): Format {
  return keepFormat ? { kind: "fixed", bestOf } : { kind: "byRound", ...rounds };
}

export function toFormatInputs(format: Format): FormatInputs {
  if (format.kind === "fixed") return { ...DEFAULT_FORMAT, bestOf: format.bestOf };
  const { earlierRounds, quarterFinal, semiFinal, final } = format;
  return { ...DEFAULT_FORMAT, keepFormat: false, rounds: { earlierRounds, quarterFinal, semiFinal, final } };
}

interface TournamentFormatInputProps {
  value: FormatInputs;
  onChange: (value: FormatInputs) => void;
  /** The knockout after the groups, rather than the whole tournament (spec: group-tournaments, D2). */
  isAfterGroups?: boolean;
}

/** A knockout's format: one best of throughout, or one for each stage (spec: tournaments, D1). */
export default function TournamentFormatInput({ value, onChange, isAfterGroups = false }: TournamentFormatInputProps) {
  const { keepFormat, bestOf, rounds } = value;
  const setRounds = (change: Partial<FormatInputs["rounds"]>) => onChange({ ...value, rounds: { ...rounds, ...change } });
  const setBestOf = (next: number) => onChange({ ...value, bestOf: next });
  return (
    <>
      <div className="flex items-center justify-between gap-4 rounded-md border p-4">
        <Label htmlFor="keepFormat" className="text-lg">
          Keep format throughout {isAfterGroups ? "the knockout" : "tournament"}
        </Label>
        <Switch id="keepFormat" checked={keepFormat} onCheckedChange={(keep) => onChange({ ...value, keepFormat: keep })} />
      </div>
      {keepFormat ? (
        <BestOfSlider label={isAfterGroups ? "Knockout matches" : "Best of"} value={bestOf} onChange={setBestOf} large={!isAfterGroups} />
      ) : (
        <div className="space-y-5">
          <BestOfSlider label="Earlier rounds" value={rounds.earlierRounds} onChange={(earlierRounds) => setRounds({ earlierRounds })} />
          <BestOfSlider label="Quarter-finals" value={rounds.quarterFinal} onChange={(quarterFinal) => setRounds({ quarterFinal })} />
          <BestOfSlider label="Semi-finals" value={rounds.semiFinal} onChange={(semiFinal) => setRounds({ semiFinal })} />
          <BestOfSlider label="Final" value={rounds.final} onChange={(final) => setRounds({ final })} />
          <p className="text-sm text-muted-foreground">
            {isAfterGroups
              ? "Earlier rounds apply if 16 players go through, quarter-finals if 8 or more do."
              : "Earlier rounds apply with 9 or more players, quarter-finals with 5 or more."}
          </p>
        </div>
      )}
    </>
  );
}

export function StartingScoreInput({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <div className="space-y-2">
      <span className="text-lg">Starting score</span>
      <Choice
        label="Starting score"
        options={STARTING_SCORES.map(String)}
        value={String(value)}
        onChange={(score) => onChange(Number(score))}
        className="grid-cols-4"
      />
    </div>
  );
}

interface BestOfSliderProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  /** The single best of, shown big as in the match wizard. */
  large?: boolean;
}

/** Odd numbers of legs from 1 to 31, as the match wizard allows (D1). */
export function BestOfSlider({ label, value, onChange, large = false }: BestOfSliderProps) {
  return (
    <div className={large ? "space-y-6 pt-2 text-center" : "space-y-2"}>
      {large ? (
        <div className="space-y-2">
          <h2 className="text-xl font-medium">{label}</h2>
          <p className="text-7xl font-bold text-primary">{value}</p>
        </div>
      ) : (
        <div className="flex items-baseline justify-between">
          <span className="text-lg">{label}</span>
          <span className="text-lg font-semibold">Best of {value}</span>
        </div>
      )}
      <Slider
        aria-label={large ? "Best of" : `${label}: best of`}
        value={[value]}
        min={1}
        max={31}
        step={2}
        onValueChange={([next]) => onChange(next!)}
        className="h-8"
      />
    </div>
  );
}
