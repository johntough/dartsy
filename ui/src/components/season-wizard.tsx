"use client";

import { useState } from "react";
import { CalendarDays } from "lucide-react";
import CreationCodeInput from "@/components/creation-code-input";
import { DivisionCount } from "@/components/league-details-input";
import LeagueFormatInput from "@/components/league-format-input";
import LeagueTeamsInput from "@/components/league-teams-input";
import ScreenHeading from "@/components/screen-heading";
import StepBar from "@/components/step-bar";
import TaskCard, { TASK_BUTTON, TaskNote } from "@/components/task-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreationCode } from "@/hooks/use-creation-code";
import { useToast } from "@/hooks/use-toast";
import { hasStatus } from "@/lib/api-request";
import { type League, SEASON_NAME_MAX_LENGTH } from "@/lib/league";
import { createSeason } from "@/lib/league-requests";
import {
  chosenDivisions,
  chosenNames,
  chosenRules,
  divisionsProblem,
  formatFrom,
  seasonNameProblem,
  setupFrom,
  startLimits,
  startProblem,
} from "@/lib/league-setup";

interface SeasonWizardProps {
  league: League & { manage: NonNullable<League["manage"]> };
  /** Called with the new season's ID once it's stored. */
  onCreated: (seasonId: string) => void;
  /** The league has been changed elsewhere since it was loaded: loads it again, keeping what's been entered. */
  onStale: () => Promise<void>;
  onCancel: () => void;
}

type Step = "Code" | "Name" | "Teams and match format" | "Start date";
const STEPS: Step[] = ["Name", "Teams and match format", "Start date"];

/**
 * Making a season (spec: leagues, D9, D10; creation-codes, D21): a code, if the league has no season left, its name, then its divisions, teams and rules, filled in from the last season,
 * then when it starts. As the league wizard, its ID is made when it opens.
 */
export default function SeasonWizard({ league, onCreated, onStale, onCancel }: SeasonWizardProps) {
  const { toast } = useToast();
  const { setup, version, seasonsAllowed } = league.manage;
  const [seasonId] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState(1);
  const creationCode = useCreationCode("league");
  const [name, setName] = useState("");
  const [divisions, setDivisions] = useState(() => setupFrom(setup.divisions, setup.divisionNames));
  const [format, setFormat] = useState(() => formatFrom(setup.rules));
  const [startDate, setStartDate] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  const nameProblem = seasonNameProblem(name, league.seasons.map((season) => season.name));
  const teamsProblem = divisionsProblem(divisions);
  const dateProblem = startProblem(startDate, new Date());
  const needsCode = seasonsAllowed === 0;
  const steps: Step[] = needsCode ? ["Code", ...STEPS] : STEPS;
  const stepName = steps[step - 1]!;
  const canGoOn = {
    Code: creationCode.canCheck,
    Name: nameProblem === null,
    "Teams and match format": teamsProblem === null,
    "Start date": startDate !== "" && dateProblem === null,
  }[stepName];
  const { min, max } = startLimits(new Date());

  const next = async () => {
    if (stepName !== "Code" || (await creationCode.check())) setStep(step + 1);
  };

  const create = async () => {
    setIsBusy(true);
    try {
      await createSeason(league.leagueId, {
        seasonId,
        name: name.trim(),
        startDate,
        divisions: chosenDivisions(divisions),
        divisionNames: chosenNames(divisions),
        rules: chosenRules(format, divisions.count),
        expectedVersion: version,
        ...(needsCode && { code: creationCode.code }),
      });
      onCreated(seasonId);
      return;
    } catch (error) {
      console.error("Couldn't create the season", error);
      if (hasStatus(error, 409)) {
        toast({ title: "This League Was Updated Elsewhere", description: "What you entered is kept: check it and try again." });
        // First, as whether it needs a code may change.
        setStep(1);
        await onStale();
      } else if (hasStatus(error, 403) && needsCode) {
        // Used or expired since it was checked. Everything else is kept (creation-codes, D15).
        creationCode.refuse();
        setStep(1);
      } else {
        toast({ title: "Couldn't Create the Season", description: "Please try again.", variant: "destructive" });
      }
    }
    setIsBusy(false);
  };

  return (
    <TaskCard
      step={step}
      isBusy={isBusy}
      heading={
        <>
          <ScreenHeading icon={CalendarDays} title="New Season" />
          <StepBar step={step} of={steps.length} name={stepName} />
        </>
      }
      note={stepName === "Teams and match format" && teamsProblem !== null && <TaskNote>{teamsProblem}</TaskNote>}
      footer={
        <>
          <Button variant="outline" onClick={step === 1 ? onCancel : () => setStep(step - 1)} disabled={isBusy} className={TASK_BUTTON}>
            {step === 1 ? "Cancel" : "Back"}
          </Button>
          {step < steps.length ? (
            <Button onClick={next} disabled={!canGoOn} className={TASK_BUTTON}>
              {creationCode.isChecking ? "Checking…" : "Next"}
            </Button>
          ) : (
            <Button onClick={create} disabled={!canGoOn || isBusy} className={TASK_BUTTON}>
              {isBusy ? "Creating…" : "Create Season"}
            </Button>
          )}
        </>
      }
    >
      {stepName === "Code" && <CreationCodeInput kind="league" what="season" {...creationCode.input} onEnter={next} />}
      {stepName === "Name" && (
        <div className="space-y-2">
          <p className="pb-2 text-muted-foreground">
            A season of <span className="font-medium text-foreground">{league.name}</span>.
          </p>
          <Label htmlFor="seasonName" className="text-lg">
            Season name
          </Label>
          <Input
            id="seasonName"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={SEASON_NAME_MAX_LENGTH}
            autoComplete="off"
            autoCapitalize="words"
            aria-describedby="seasonNameNote"
            className="h-14 text-xl"
          />
          <p
            id="seasonNameNote"
            aria-live="polite"
            className={name === "" || nameProblem === null ? "text-sm text-muted-foreground" : "text-sm text-red-700 dark:text-red-300"}
          >
            {name === "" ? "For example, Winter 2026/27." : nameProblem}
          </p>
        </div>
      )}
      {stepName === "Teams and match format" && (
        <div className="space-y-8">
          <p className="text-muted-foreground">
            {league.seasons.length === 0 ? "As you set up the league" : "Filled in from the last season"}: change anything that&apos;s
            different. Teams and rules are fixed once the season is created.
          </p>
          <DivisionCount value={divisions.count} onChange={(count) => setDivisions({ ...divisions, count })} />
          <LeagueTeamsInput value={divisions} onChange={setDivisions} />
          <LeagueFormatInput count={divisions.count} names={divisions.names} value={format} onChange={setFormat} />
        </div>
      )}
      {stepName === "Start date" && (
        <div className="space-y-2">
          <Label htmlFor="startDate" className="text-lg">
            Start date
          </Label>
          <Input
            id="startDate"
            type="date"
            required
            min={min}
            max={max}
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
            aria-invalid={dateProblem !== null}
            aria-describedby="startNote"
            className="h-14 min-w-0 appearance-none text-lg"
          />
          <p
            id="startNote"
            aria-live="polite"
            className={dateProblem === null ? "text-sm text-muted-foreground" : "text-sm text-red-700 dark:text-red-300"}
          >
            {dateProblem ?? "It can be in the past, for a season already under way. You'll add its fixtures next."}
          </p>
        </div>
      )}
    </TaskCard>
  );
}
