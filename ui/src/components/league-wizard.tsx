"use client";

import { useState } from "react";
import { ListOrdered } from "lucide-react";
import LeagueDetailsInput, { addressOf, type LeagueDetails } from "@/components/league-details-input";
import LeagueRulesInput from "@/components/league-rules-input";
import LeagueTeamsInput from "@/components/league-teams-input";
import ScreenHeading from "@/components/screen-heading";
import StepBar from "@/components/step-bar";
import TaskCard, { TASK_BUTTON, TaskNote } from "@/components/task-card";
import { Button } from "@/components/ui/button";
import { useAddressCheck } from "@/hooks/use-address-check";
import { useToast } from "@/hooks/use-toast";
import { hasStatus } from "@/lib/api-request";
import type { League } from "@/lib/league";
import { createLeague } from "@/lib/league-requests";
import {
  addressProblem,
  chosenDivisions,
  cleanDescription,
  DEFAULT_RULES,
  divisionsProblem,
  isLeagueName,
  setupFrom,
  toRules,
} from "@/lib/league-setup";

interface LeagueWizardProps {
  /** Called with the league once it's stored. */
  onCreated: (league: League) => void;
  onCancel: () => void;
}

const STEPS = ["Name and divisions", "Teams", "Match format and points"];

/**
 * Making a league (spec: leagues, D5): its details, its divisions' teams, then the match format. Going back keeps what was
 * entered. Its ID is made when the wizard opens, so if the request fails after it was stored, trying again returns the
 * same league rather than making a second one.
 */
export default function LeagueWizard({ onCreated, onCancel }: LeagueWizardProps) {
  const { toast } = useToast();
  const [leagueId] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState(1);
  const [details, setDetails] = useState<LeagueDetails>({ name: "", address: null, description: "", isPublic: true });
  const [divisions, setDivisions] = useState(() => setupFrom([[]]));
  const [rules, setRules] = useState(DEFAULT_RULES);
  const [isBusy, setIsBusy] = useState(false);
  const address = addressOf(details);
  const { isFree, check } = useAddressCheck(address);

  const teamsProblem = divisionsProblem(divisions);
  const canGoOn = step === 1 ? isLeagueName(details.name) && addressProblem(address) === null && isFree !== false : teamsProblem === null;

  const next = async () => {
    if (step === 1 && isFree === null) {
      setIsBusy(true);
      try {
        // It's now said to be taken.
        if (!(await check())) return;
      } catch (error) {
        console.error("Couldn't check the address", error);
        toast({ title: "Couldn't Check the Address", description: "Please try again.", variant: "destructive" });
        return;
      } finally {
        setIsBusy(false);
      }
    }
    setStep(step + 1);
  };

  const create = async () => {
    setIsBusy(true);
    try {
      onCreated(
        await createLeague({
          leagueId,
          name: details.name.trim(),
          description: cleanDescription(details.description),
          address,
          isPublic: details.isPublic,
          divisions: chosenDivisions(divisions),
          rules: toRules(rules),
        }),
      );
      return;
    } catch (error) {
      console.error("Couldn't create the league", error);
      // Someone may have taken the address since step 1.
      if (hasStatus(error, 409) && (await check().catch(() => true)) === false) {
        toast({ title: "That Address Has Just Been Taken", description: "Choose another. Everything else is kept.", variant: "destructive" });
        setStep(1);
      } else {
        toast({ title: "Couldn't Create the League", description: "Please try again.", variant: "destructive" });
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
          <ScreenHeading icon={ListOrdered} title="New League" />
          <StepBar step={step} of={STEPS.length} name={STEPS[step - 1]!} />
        </>
      }
      note={step === 2 && teamsProblem !== null && <TaskNote>{teamsProblem}</TaskNote>}
      footer={
        <>
          <Button variant="outline" onClick={step === 1 ? onCancel : () => setStep(step - 1)} disabled={isBusy} className={TASK_BUTTON}>
            {step === 1 ? "Cancel" : "Back"}
          </Button>
          {step < STEPS.length ? (
            <Button onClick={next} disabled={!canGoOn || isBusy} className={TASK_BUTTON}>
              Next
            </Button>
          ) : (
            <Button onClick={create} disabled={isBusy} className={TASK_BUTTON}>
              {isBusy ? "Creating…" : "Create League"}
            </Button>
          )}
        </>
      }
    >
      {step === 1 && (
        <LeagueDetailsInput
          value={details}
          onChange={setDetails}
          isFree={isFree}
          divisionCount={divisions.count}
          onDivisionCount={(count) => setDivisions({ ...divisions, count })}
        />
      )}
      {step === 2 && <LeagueTeamsInput value={divisions} onChange={setDivisions} />}
      {step === 3 && <LeagueRulesInput value={rules} onChange={setRules} />}
    </TaskCard>
  );
}
