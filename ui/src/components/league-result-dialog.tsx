"use client";

import { type ComponentProps, useState } from "react";
import { Minus, Pencil, Plus, X } from "lucide-react";
import Choice from "@/components/choice";
import ScreenHeading from "@/components/screen-heading";
import TaskCard, { TASK_BUTTON, TaskNote } from "@/components/task-card";
import TaskDialog from "@/components/task-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ChangeOutcome } from "@/hooks/use-league";
import type { Fixture, MatchResult, Team } from "@/lib/league";
import { calendarDate, matchDate } from "@/lib/league-home";
import {
  addEntry,
  draftFrom,
  entryCount,
  MAX_ENTRIES,
  playerProblem,
  removeEntry,
  type ResultDivision,
  type ResultDraft,
  scoreProblem,
  type StatEntry,
  type StatKind,
  suggestPlayers,
  toResult,
  typedGames,
  valueProblem,
} from "@/lib/league-results";
import { NAME_INPUT_PROPS } from "@/lib/name-input";

interface LeagueResultDialogProps {
  division: ResultDivision;
  fixture: Fixture;
  isPublic: boolean;
  isSaving: boolean;
  /** With null to clear it, and the `changeId` of the one that's there: null for none. */
  onSave: (result: MatchResult | null, changeId: string | null) => Promise<ChangeOutcome>;
  onClose: () => void;
}

const KINDS: { kind: StatKind; title: string; add: string; value: string; hint: string; show: (value: number) => string }[] = [
  { kind: "oneEighties", title: "180s", add: "Add 180s", value: "How many", hint: "How many 180s they hit in this match.", show: (value) => `× ${value}` },
  { kind: "checkouts", title: "High checkouts", add: "Add a high checkout", value: "Checkout", hint: "Usually those of 100 or more.", show: String },
  { kind: "bestLegs", title: "Best legs", add: "Add a best leg", value: "Darts", hint: "Usually those won in 18 darts or fewer.", show: (value) => `${value} darts` },
];

/** Entering, correcting or clearing a match's result, with any 180s, high checkouts and best legs (spec: leagues, D22, D23, D27-D29). */
export default function LeagueResultDialog({ division, fixture, isPublic, isSaving, onSave, onClose }: LeagueResultDialogProps) {
  const existing = division.results.find((result) => result.fixtureId === fixture.fixtureId);
  const [draft, setDraft] = useState(() => draftFrom(existing));
  const [adding, setAdding] = useState<StatKind | null>(null);
  const [isClearing, setIsClearing] = useState(false);

  const { bestOf } = division.season.rules;
  const teamFor = (teamId: string) => division.teams.find((team) => team.teamId === teamId)!;
  const home = teamFor(fixture.homeId);
  const away = teamFor(fixture.awayId);
  const today = calendarDate(new Date());
  const changeId = existing?.manage?.changeId ?? null;
  const problem = scoreProblem(draft.score, bestOf);
  const title = existing === undefined ? "Enter Result" : "Change Result";

  const setGames = (side: "home" | "away") => (games: number) => setDraft({ ...draft, score: { ...draft.score, [side]: games } });

  return (
    <TaskDialog title={`${title}: ${home.name} v ${away.name}`} onClose={() => !isSaving && onClose()}>
      <TaskCard
        isDialog
        isBusy={isSaving}
        heading={<ScreenHeading icon={Pencil} title={title} />}
        note={
          // A stat half entered isn't lost by saving.
          (adding !== null || problem !== null) && <TaskNote>{adding !== null ? "Add or cancel the entry above first." : problem}</TaskNote>
        }
        footer={
          <>
            <Button variant="outline" className={TASK_BUTTON} disabled={isSaving} onClick={onClose}>
              Cancel
            </Button>
            <Button className={TASK_BUTTON} disabled={isSaving || adding !== null || problem !== null} onClick={() => onSave(toResult(draft), changeId)}>
              {isSaving ? "Saving…" : "Save Result"}
            </Button>
          </>
        }
      >
        <div className="-mt-3 space-y-5">
          <p className="text-muted-foreground">
            {matchDate(fixture.date, today)} · Best of {bestOf}
          </p>
          <div className="space-y-2">
            <Games team={home} games={draft.score.home} max={bestOf} onChange={setGames("home")} />
            <Games team={away} games={draft.score.away} max={bestOf} onChange={setGames("away")} />
          </div>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Stats (optional){isPublic && ". Anyone can see this league, so a first name and initial is enough."}
            </p>
            {KINDS.map(({ kind, title: heading, add, show, ...form }) => (
              <section key={kind} aria-label={heading} className="space-y-2">
                <div className="flex min-h-11 items-center justify-between">
                  <h2 className="font-semibold">{heading}</h2>
                  {adding === null && entryCount(draft) < MAX_ENTRIES && (
                    <Button variant="ghost" className="h-11 px-3 text-base text-primary" aria-label={add} onClick={() => setAdding(kind)}>
                      <Plus aria-hidden />
                      Add
                    </Button>
                  )}
                </div>
                {draft.stats[kind].length > 0 && (
                  <ul className="divide-y rounded-md border">
                    {draft.stats[kind].map((entry, index) => (
                      <li key={index} className="flex min-h-11 items-center gap-2 pl-3">
                        <span className="min-w-0 flex-1 wrap-break-word">
                          <span className="font-semibold">{entry.player}</span>{" "}
                          <span className="text-sm text-muted-foreground">{teamFor(entry.teamId).name}</span>
                        </span>
                        <span className="shrink-0 font-bold text-primary">{show(entry.value)}</span>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-11 w-11 shrink-0 text-muted-foreground"
                          aria-label={`Remove ${entry.player}, ${show(entry.value)}`}
                          onClick={() => setDraft(removeEntry(draft, kind, index))}
                        >
                          <X className="size-5!" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                {adding === kind && (
                  <AddEntry
                    kind={kind}
                    label={add}
                    valueLabel={form.value}
                    hint={form.hint}
                    teams={[home, away]}
                    division={division}
                    draft={draft}
                    onAdd={(entry) => {
                      setDraft(addEntry(draft, kind, entry));
                      setAdding(null);
                    }}
                    onCancel={() => setAdding(null)}
                  />
                )}
              </section>
            ))}
          </div>
          {existing !== undefined && (
            <div className="space-y-3 border-t pt-4">
              {existing.manage !== null && (
                <p className="text-sm text-muted-foreground">
                  Last changed by {existing.manage.changedBy}, {matchDate(calendarDate(new Date(existing.manage.changedAt)), today)}.
                </p>
              )}
              {isClearing ? (
                <div role="group" aria-label="Clear this result" className="space-y-3 rounded-md border p-3">
                  <p>Clear this result and its stats? The match goes back to Fixtures.</p>
                  <div className="flex gap-2">
                    <Button variant="outline" className="h-12 flex-1" onClick={() => setIsClearing(false)}>
                      Keep It
                    </Button>
                    <Button className="h-12 flex-1 bg-red-700 text-white hover:bg-red-800" onClick={() => onSave(null, changeId)}>
                      Clear Result
                    </Button>
                  </div>
                </div>
              ) : (
                <Button variant="outline" className="h-12 text-red-700 dark:text-red-300" onClick={() => setIsClearing(true)}>
                  Clear this result
                </Button>
              )}
            </div>
          )}
        </div>
      </TaskCard>
    </TaskDialog>
  );
}

interface NumberInputProps extends Omit<ComponentProps<"input">, "value"> {
  value: string;
  onType: (text: string) => void;
}

/**
 * A number that's replaced by what's typed. Tapped, it's only a placeholder: selecting it instead doesn't last in Safari,
 * which then puts the caret where it was tapped, so that a 7 typed over a 0 would be 70.
 */
function NumberInput({ value, placeholder, onType, ...props }: NumberInputProps) {
  const [isUntouched, setIsUntouched] = useState(false);
  return (
    <input
      {...props}
      inputMode="numeric"
      autoComplete="off"
      value={isUntouched ? "" : value}
      placeholder={isUntouched && value !== "" ? value : placeholder}
      onFocus={() => setIsUntouched(true)}
      onBlur={() => setIsUntouched(false)}
      onChange={(event) => {
        setIsUntouched(false);
        onType(event.target.value);
      }}
    />
  );
}

/** A team's games: one at a time with the buttons, or typed. */
function Games({ team, games, max, onChange }: { team: Team; games: number; max: number; onChange: (games: number) => void }) {
  const step = "h-12 w-12 shrink-0";
  return (
    <div className="flex items-center gap-1 rounded-md border p-2 pl-3 sm:gap-2">
      <span className="min-w-0 flex-1 text-lg font-semibold wrap-break-word">{team.name}</span>
      <Button variant="outline" size="icon" className={step} aria-label={`One game fewer for ${team.name}`} disabled={games === 0} onClick={() => onChange(games - 1)}>
        <Minus />
      </Button>
      <NumberInput
        aria-label={`${team.name}'s games`}
        value={String(games)}
        onType={(text) => onChange(typedGames(text))}
        className="h-12 w-12 rounded-md bg-transparent text-center text-3xl font-bold tabular-nums placeholder:text-muted-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      />
      <Button variant="outline" size="icon" className={step} aria-label={`One game more for ${team.name}`} disabled={games >= max} onClick={() => onChange(games + 1)}>
        <Plus />
      </Button>
    </div>
  );
}

interface AddEntryProps {
  kind: StatKind;
  label: string;
  valueLabel: string;
  hint: string;
  /** Home, then away. */
  teams: [Team, Team];
  division: ResultDivision;
  draft: ResultDraft;
  onAdd: (entry: StatEntry) => void;
  onCancel: () => void;
}

function AddEntry({ kind, label, valueLabel, hint, teams, division, draft, onAdd, onCancel }: AddEntryProps) {
  const [teamId, setTeamId] = useState(teams[0].teamId);
  const [player, setPlayer] = useState("");
  const [value, setValue] = useState(kind === "oneEighties" ? "1" : "");
  const suggested = suggestPlayers(division, draft, teamId, player);
  const badName = playerProblem(player);
  const badValue = value === "" ? "" : valueProblem(kind, Number(value));
  // Nothing's wrong with what hasn't been typed yet.
  const problem = (player.trim() !== "" && badName) || badValue;
  const canAdd = badName === null && badValue === null;
  return (
    <form
      aria-label={label}
      className="space-y-3 rounded-md border-2 border-primary/30 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (canAdd) onAdd({ teamId, player, value: Number(value) });
      }}
    >
      <Choice
        label="Team"
        options={teams.map((team) => team.name)}
        value={teams.find((team) => team.teamId === teamId)!.name}
        onChange={(name) => setTeamId(teams.find((team) => team.name === name)!.teamId)}
        className="grid-cols-2"
        wrap
      />
      <div className="flex gap-2">
        <Input
          {...NAME_INPUT_PROPS}
          autoFocus
          aria-label="Player"
          placeholder="Player"
          value={player}
          onChange={(event) => setPlayer(event.target.value)}
          className="h-12 min-w-0 flex-1 text-base"
        />
        <NumberInput
          aria-label={valueLabel}
          placeholder={valueLabel}
          value={value}
          onType={(text) => setValue(text.replace(/\D/g, "").slice(0, 3))}
          className="h-12 w-28 shrink-0 rounded-md border border-input bg-background px-3 text-base outline-hidden placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      {suggested.length > 0 && (
        <div role="group" aria-label="Players this season" className="flex flex-wrap gap-2">
          {suggested.map((name) => (
            <Button key={name} type="button" variant="outline" className="h-10 px-3" onClick={() => setPlayer(name)}>
              {name}
            </Button>
          ))}
        </div>
      )}
      <p aria-live="polite" className={problem ? "text-sm text-red-700 dark:text-red-300" : "text-sm text-muted-foreground"}>
        {problem || hint}
      </p>
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="h-12 flex-1" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" className="h-12 flex-1" disabled={!canAdd}>
          Add
        </Button>
      </div>
    </form>
  );
}
