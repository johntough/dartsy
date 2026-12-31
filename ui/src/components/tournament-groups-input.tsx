"use client";

import Choice from "@/components/choice";
import TournamentFormatInput, { BestOfSlider, type FormatInputs, StartingScoreInput } from "@/components/tournament-format-input";
import { Slider } from "@/components/ui/slider";
import {
  advancingFor,
  groupCountsFor,
  type GroupSplit,
  MAX_GROUP_PLAYERS,
  MIN_GROUP_PLAYERS,
  splitFor,
  splitText,
} from "@/lib/group-setup";

/** What's chosen about a tournament with groups, but for how its players are split. */
export interface GroupOptions {
  maxPlayers: number;
  /** The groups' matches. */
  bestOf: number;
  startingScore: number;
  /** The knockout's. */
  format: FormatInputs;
}

interface TournamentGroupOptionsInputProps {
  value: GroupOptions;
  onChange: (value: GroupOptions) => void;
}

/** A tournament with groups' settings (spec: group-tournaments, D1-D3). Its boards and live viewing aren't a choice. */
export function TournamentGroupOptionsInput({ value, onChange }: TournamentGroupOptionsInputProps) {
  const { maxPlayers, bestOf, startingScore, format } = value;
  return (
    <>
      <div className="space-y-2">
        <div className="flex items-baseline justify-between">
          <span className="text-lg">Maximum players</span>
          <span className="text-lg font-semibold">{maxPlayers}</span>
        </div>
        <Slider
          aria-label="Maximum players"
          value={[maxPlayers]}
          min={MIN_GROUP_PLAYERS}
          max={MAX_GROUP_PLAYERS}
          step={1}
          onValueChange={([next]) => onChange({ ...value, maxPlayers: next! })}
          className="h-8"
        />
        <p className="text-sm text-muted-foreground">Fewer can play. The groups are worked out from the players you add.</p>
      </div>
      <StartingScoreInput value={startingScore} onChange={(next) => onChange({ ...value, startingScore: next })} />
      <BestOfSlider label="Group matches" value={bestOf} onChange={(next) => onChange({ ...value, bestOf: next })} />
      <TournamentFormatInput isAfterGroups value={format} onChange={(next) => onChange({ ...value, format: next })} />
    </>
  );
}

interface TournamentSplitInputProps {
  players: number;
  /** What the organiser chose, if they have. */
  chosen: GroupSplit | null;
  onChoose: (split: GroupSplit) => void;
}

/** How the players are split into groups, in words, and the other ways they could be (D4, D5). */
export function TournamentSplitInput({ players, chosen, onChoose }: TournamentSplitInputProps) {
  const split = splitFor(players, chosen);
  if (split === null) {
    return <p className="text-muted-foreground">Groups need {MIN_GROUP_PLAYERS} to {MAX_GROUP_PLAYERS} players.</p>;
  }
  const { groupCount, advancing } = split;
  const isMoved = chosen !== null && (chosen.groupCount !== groupCount || chosen.advancing !== advancing);
  return (
    <div className="space-y-5">
      <div className="space-y-2" aria-live="polite">
        <p className="rounded-md bg-muted p-4 text-lg">{splitText(players, split)}</p>
        {isMoved && <p className="font-medium">What you chose before doesn&apos;t fit {players} players, so the groups have changed.</p>}
      </div>
      <div className="space-y-2">
        <span className="text-lg">Number of groups</span>
        <Choice
          label="Number of groups"
          options={groupCountsFor(players).map(String)}
          value={String(groupCount)}
          onChange={(count) => onChoose(splitFor(players, { groupCount: Number(count), advancing })!)}
          className="auto-cols-fr grid-flow-col"
        />
      </div>
      <div className="space-y-2">
        <span className="text-lg">Go through from each group</span>
        <Choice
          label="Go through from each group"
          options={advancingFor(players, groupCount).map(String)}
          value={String(advancing)}
          onChange={(count) => onChoose({ groupCount, advancing: Number(count) })}
          className="auto-cols-fr grid-flow-col"
        />
      </div>
      <p className="text-sm text-muted-foreground">Each group plays on its own board, scored on a device you pair with it.</p>
    </div>
  );
}
