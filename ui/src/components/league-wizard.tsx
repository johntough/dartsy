"use client";

import { useState } from "react";
import { ListOrdered } from "lucide-react";
import CreationCodeInput from "@/components/creation-code-input";
import LeagueDetailsInput, { addressOf, DivisionCount, type LeagueDetails } from "@/components/league-details-input";
import LeagueFormatInput from "@/components/league-format-input";
import LeagueTeamsInput from "@/components/league-teams-input";
import ScreenHeading from "@/components/screen-heading";
import StepBar from "@/components/step-bar";
import TaskCard, { TASK_BUTTON, TaskNote } from "@/components/task-card";
import { Button } from "@/components/ui/button";
import { useAddressCheck } from "@/hooks/use-address-check";
import { useCreationCode } from "@/hooks/use-creation-code";
import { useToast } from "@/hooks/use-toast";
import { hasStatus } from "@/lib/api-request";
import type { League } from "@/lib/league";
import { createLeague } from "@/lib/league-requests";
import {
  addressProblem,
  chosenDivisions,
  chosenNames,
  chosenRules,
  cleanDescription,
  DEFAULT_FORMAT,
  divisionsProblem,
  isLeagueName,
  setupFrom,
} from "@/lib/league-setup";

interface LeagueWizardProps {
  /** Called with the league once it's stored. */
  onCreated: (league: League) => void;
  onCancel: () => void;
}

const STEPS = ["Code", "Name and divisions", "Teams", "Match format and points"];

/**
 * Making a league (spec: leagues, D5; creation-codes, D20): the code that lets them, its details, its divisions' teams, then
 * the match format. Going back keeps what was entered. Its ID is made when the wizard opens, so if the request fails after it was stored, trying again returns the
 * same league rather than making a second one.
 */
export default function LeagueWizard({ onCreated, onCancel }: LeagueWizardProps) {
  const { toast } = useToast();
  const [leagueId] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState(1);
  const creationCode = useCreationCode("league");
  const [details, setDetails] = useState<LeagueDetails>({ name: "", address: null, description: "", isPublic: true });
  const [divisions, setDivisions] = useState(() => setupFrom([[]]));
  const [format, setFormat] = useState(DEFAULT_FORMAT);
  const [isBusy, setIsBusy] = useState(false);
  const address = addressOf(details);
  const { isFree, check } = useAddressCheck(address);

  const teamsProblem = divisionsProblem(divisions);
  const canGoOn = [
    creationCode.canCheck,
    isLeagueName(details.name) && addressProblem(address) === null && isFree !== false,
    teamsProblem === null,
  ][step - 1];

  const next = async () => {
    if (step === 1 && !(await creationCode.check())) return;
    if (step === 2 && isFree === null) {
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
          divisionNames: chosenNames(divisions),
          rules: chosenRules(format, divisions.count),
          code: creationCode.code,
        }),
      );
      return;
    } catch (error) {
      console.error("Couldn't create the league", error);
      if (hasStatus(error, 403)) {
        // Used or expired since it was checked. Everything else is kept (creation-codes, D15).
        creationCode.refuse();
        setStep(1);
        // Someone may have taken the address since step 2.
      } else if (hasStatus(error, 409) && (await check().catch(() => true)) === false) {
        toast({ title: "That Address Has Just Been Taken", description: "Choose another. Everything else is kept.", variant: "destructive" });
        setStep(2);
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
      note={step === 3 && teamsProblem !== null && <TaskNote>{teamsProblem}</TaskNote>}
      footer={
        <>
          <Button variant="outline" onClick={step === 1 ? onCancel : () => setStep(step - 1)} disabled={isBusy} className={TASK_BUTTON}>
            {step === 1 ? "Cancel" : "Back"}
          </Button>
          {step < STEPS.length ? (
            <Button onClick={next} disabled={!canGoOn || isBusy} className={TASK_BUTTON}>
              {creationCode.isChecking ? "Checking…" : "Next"}
            </Button>
          ) : (
            <Button onClick={create} disabled={isBusy} className={TASK_BUTTON}>
              {isBusy ? "Creating…" : "Create League"}
            </Button>
          )}
        </>
      }
    >
      {step === 1 && <CreationCodeInput kind="league" {...creationCode.input} onEnter={next} />}
      {step === 2 && (
        <LeagueDetailsInput value={details} onChange={setDetails} isFree={isFree}>
          <DivisionCount value={divisions.count} onChange={(count) => setDivisions({ ...divisions, count })} />
        </LeagueDetailsInput>
      )}
      {step === 3 && <LeagueTeamsInput value={divisions} onChange={setDivisions} />}
      {step === 4 && <LeagueFormatInput count={divisions.count} names={divisions.names} value={format} onChange={setFormat} />}
    </TaskCard>
  );
}
