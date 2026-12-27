"use client";

import { useCallback, useEffect, useState } from "react";
import { addressProblem } from "@/lib/league-setup";
import { isAddressFree } from "@/lib/league-requests";

/** How long after the last key an address is checked. */
export const CHECK_DELAY_MS = 400;

/** What's known of an address: null until the server has said, or if it couldn't. */
export type IsFree = boolean | null;

/**
 * Whether a league's address is free (spec: leagues, D31), asked a moment after typing stops. `check` asks at once: before
 * leaving the step, if there's been no answer yet. `own` are addresses a league already has, or had, and can go back to.
 */
export function useAddressCheck(address: string, own: readonly string[] = []): { isFree: IsFree; check: () => Promise<boolean> } {
  const [answer, setAnswer] = useState<{ address: string; isFree: boolean } | null>(null);

  const check = useCallback(async () => {
    const isFree = await isAddressFree(address);
    setAnswer({ address, isFree });
    return isFree;
  }, [address]);

  const isOwn = own.includes(address);

  useEffect(() => {
    if (isOwn || addressProblem(address) !== null) return;
    const timer = setTimeout(() => {
      // Next asks again.
      check().catch((error) => console.error("Couldn't check the address", error));
    }, CHECK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [address, check, isOwn]);

  // An answer about what was typed before says nothing about this.
  return { isFree: isOwn ? true : answer?.address === address ? answer.isFree : null, check };
}
