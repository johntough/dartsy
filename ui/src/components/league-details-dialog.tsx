"use client";

import { useState } from "react";
import { Settings } from "lucide-react";
import LeagueDetailsInput, { addressOf, type LeagueDetails } from "@/components/league-details-input";
import ScreenHeading from "@/components/screen-heading";
import TaskCard, { TASK_BUTTON, TaskNote } from "@/components/task-card";
import TaskDialog from "@/components/task-dialog";
import { Button } from "@/components/ui/button";
import { useAddressCheck } from "@/hooks/use-address-check";
import { type League, MAX_OLD_ADDRESSES } from "@/lib/league";
import type { EditLeagueRequest } from "@/lib/league-requests";
import { addressProblem, cleanDescription, isLeagueName } from "@/lib/league-setup";

interface LeagueDetailsDialogProps {
  league: League;
  isBusy: boolean;
  onSave: (edit: Omit<EditLeagueRequest, "expectedVersion">) => void;
  onClose: () => void;
}

/** A league's name, address, description and who can see it (spec: leagues, D34, D40). Its old addresses keep working. */
export default function LeagueDetailsDialog({ league, isBusy, onSave, onClose }: LeagueDetailsDialogProps) {
  const { name, address: current, description, isPublic } = league;
  const [details, setDetails] = useState<LeagueDetails>({ name, address: current, description, isPublic });
  const { oldAddresses } = league.manage!;
  const own = [current, ...oldAddresses];
  const address = addressOf(details);
  const { isFree } = useAddressCheck(address, own);

  const isNew = !own.includes(address);
  const isFull = isNew && oldAddresses.length >= MAX_OLD_ADDRESSES;
  const canSave = isLeagueName(details.name) && addressProblem(address) === null && isFree === true && !isFull;
  const note = isFull
    ? `This league has had ${MAX_OLD_ADDRESSES} other addresses, the most there can be. You can go back to one of them.`
    : address !== current
      ? `Links to dartsy.co.uk/leagues/${current} will keep working.`
      : null;

  return (
    <TaskDialog title="League Details" onClose={() => !isBusy && onClose()}>
      <TaskCard
        isDialog
        isBusy={isBusy}
        heading={<ScreenHeading icon={Settings} title="League Details" />}
        note={note !== null && <TaskNote>{note}</TaskNote>}
        footer={
          <>
            <Button variant="outline" className={TASK_BUTTON} disabled={isBusy} onClick={onClose}>
              Cancel
            </Button>
            <Button
              className={TASK_BUTTON}
              disabled={!canSave || isBusy}
              onClick={() => onSave({ name: details.name.trim(), description: cleanDescription(details.description), address, isPublic: details.isPublic })}
            >
              {isBusy ? "Saving…" : "Save"}
            </Button>
          </>
        }
      >
        <LeagueDetailsInput value={details} onChange={setDetails} isFree={isFree} />
      </TaskCard>
    </TaskDialog>
  );
}
