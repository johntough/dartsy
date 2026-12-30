"use client";

import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { hasStatus } from "@/lib/api-request";

export type ChangeOutcome = "saved" | "reloaded" | "failed";

/** Makes a change: `what` completes "Couldn't …" if it fails. */
export type RunChange = (what: string, action: () => Promise<void>) => Promise<ChangeOutcome>;

/**
 * Changes to something several people run (spec: leagues, D36; group-tournaments, D56): "saved"; "reloaded" when someone
 * else's change got there first, so what was being changed may be different now; or "failed", to try again.
 */
export function useChange(changing: "League" | "Tournament", reload: () => Promise<unknown>): { isSaving: boolean; run: RunChange } {
  const { toast } = useToast();
  const [isSaving, setIsSaving] = useState(false);
  const run: RunChange = async (what, action) => {
    setIsSaving(true);
    try {
      await action();
      return "saved";
    } catch (error) {
      console.error(`Couldn't ${what}`, error);
      if (hasStatus(error, 409)) {
        await reload();
        toast({ title: `This ${changing} Was Updated Elsewhere`, description: "It's been reloaded: check it and try again." });
        return "reloaded";
      }
      toast({ title: `Couldn't ${what}`, description: "Please try again.", variant: "destructive" });
      return "failed";
    } finally {
      setIsSaving(false);
    }
  };
  return { isSaving, run };
}
