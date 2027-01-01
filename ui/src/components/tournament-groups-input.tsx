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
  /** The lowest the maximum can be, if places have been taken. */
  lowest?: number;
}

/** A tournament with groups' settings (spec: group-tournaments, D1-D3). Its boards and live viewing aren't a choice. */
export function TournamentGroupOptionsInput({ value, onChange, lowest = MIN_GROUP_PLAYERS }: TournamentGroupOptionsInputProps) {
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
          min={lowest}
          max={MAX_GROUP_PLAYERS}
          step={1}
          onValueChange={([next]) => onChange({ ...value, maxPlayers: next! })}
          className="h-8"
        />
        <p className="text-sm text-muted-foreground">Fewer can play. The groups are worked out from how many do.</p>
      </div>
      <StartingScoreInput value={startingScore} onChange={(next) => onChange({ ...value, startingScore: next })} />
      <BestOfSlider label="Group matches" value={bestOf} onChange={(next) => onChange({ ...value, bestOf: next })} />
      <TournamentFormatInput isAfterGroups value={format} onChange={(next) => onChange({ ...value, format: next })} />
    </>
  );
}

interface TournamentSplitInputProps {
  /** As many as groups can have: 8 to 48. */
  players: number;
  /** Too few are confirmed to know yet, so this is for as many as there can be (spec: tournament-registration, D15). */
  isExpected: boolean;
  /** What the organiser chose, if they have. */
  chosen: GroupSplit | null;
  onChoose: (split: GroupSplit) => void;
}

/** How the players are split into groups, in words, and the other ways they could be (D4, D5). */
export function TournamentSplitInput({ players, isExpected, chosen, onChoose }: TournamentSplitInputProps) {
  const split = splitFor(players, chosen)!;
  const { groupCount, advancing } = split;
  const isMoved = chosen !== null && (chosen.groupCount !== groupCount || chosen.advancing !== advancing);
  return (
    <div className="space-y-5">
      <div className="space-y-2" aria-live="polite">
        <p className="rounded-md bg-muted p-4 text-lg">{splitText(players, split)}</p>
        {isMoved && <p className="font-medium">What you chose before doesn&apos;t fit {players} players, so the groups have changed.</p>}
        {isExpected && (
          <p className="text-muted-foreground">
            That&apos;s if it&apos;s full. Once {MIN_GROUP_PLAYERS} players are confirmed, it&apos;s worked out from those, keeping what you choose here if it fits.
          </p>
        )}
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
