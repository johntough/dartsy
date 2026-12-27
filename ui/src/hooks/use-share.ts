"use client";

import { useCallback } from "react";
import { useToast } from "@/hooks/use-toast";

export interface Shared {
  title: string;
  /** On this site. */
  path: string;
  /** Said once it's copied: who can open it. */
  copied: string;
}

/** A path as a whole link, to send to someone. */
export const linkTo = (path: string) => new URL(path, window.location.origin).toString();

/** Shares a link with the device's share sheet, or copies it on a device without one (spec: tournaments, D15; leagues, D33). */
export function useShare(): (shared: Shared) => Promise<void> {
  const { toast } = useToast();
  return useCallback(
    async ({ title, path, copied }) => {
      const url = linkTo(path);
      if (navigator.share) {
        try {
          await navigator.share({ title, url });
        } catch {
          // Closed without sharing: nothing to say.
        }
        return;
      }
      try {
        await navigator.clipboard.writeText(url);
        toast({ title: "Link Copied", description: copied });
      } catch (error) {
        console.error("Couldn't copy the link", error);
        toast({ title: "Couldn't Copy the Link", description: url, variant: "destructive" });
      }
    },
    [toast],
  );
}
