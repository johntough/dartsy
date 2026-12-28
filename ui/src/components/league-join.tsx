"use client";

import { type ReactNode, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { ShieldCheck } from "lucide-react";
import { useApp } from "@/components/app-provider";
import { Loading, LoadFailed } from "@/components/load-state";
import { Button } from "@/components/ui/button";
import { useReloadable } from "@/hooks/use-reloadable";
import { useToast } from "@/hooks/use-toast";
import { hasStatus } from "@/lib/api-request";
import { invitationPath, leaguePath } from "@/lib/league";
import { acceptInvitation, checkInvitation } from "@/lib/league-requests";

const onHashChange = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};

/**
 * An invitation's link, /leagues/join#<code> (spec: leagues, D42, D43). Only the button uses it up: opening the link
 * doesn't, so neither does a chat app's preview of it, nor a look before signing up.
 */
export default function LeagueJoin({ isSignedIn, onLogIn }: { isSignedIn: boolean; onLogIn: (returnTo: string) => void }) {
  // Only the browser knows it: it's never sent to the site.
  const code = useSyncExternalStore(onHashChange, () => window.location.hash.slice(1), () => null);
  if (code === null) return null;
  if (isSignedIn) return <Invitation key={code} code={code} />;
  return (
    <Page title="Help run a league">
      <p className="mx-auto max-w-md text-xl text-muted-foreground">
        You&apos;ve been invited to be a darts league&apos;s administrator. Log in or sign up to see which, and to accept.
      </p>
      <Button className="h-14 px-8 text-lg" onClick={() => onLogIn(invitationPath(code))}>
        Log in or sign up
      </Button>
    </Page>
  );
}

function Invitation({ code }: { code: string }) {
  const { swap } = useApp();
  const { toast } = useToast();
  const load = useCallback(() => checkInvitation(code), [code]);
  const { state, reload, retry } = useReloadable(load);
  const [isAccepting, setIsAccepting] = useState(false);

  // They run it already: there's nothing to accept, and the invitation stays unused.
  const ownAddress = state.kind === "ready" && state.value.isAdministrator ? state.value.address : null;
  useEffect(() => {
    if (ownAddress !== null) swap(leaguePath(ownAddress));
  }, [ownAddress, swap]);

  if (state.kind === "loading" || ownAddress !== null) return <Loading what="the invitation" />;
  if (state.kind === "error") return <LoadFailed text="The invitation couldn't be checked." onRetry={retry} />;
  if (state.kind === "notFound") {
    return (
      <Page title="This invitation can't be used">
        <p className="mx-auto max-w-md text-xl text-muted-foreground">Ask for a new one.</p>
        <Button variant="outline" className="h-14 px-8 text-lg" onClick={() => swap("/leagues")}>
          See all leagues
        </Button>
      </Page>
    );
  }

  const { name, address } = state.value;
  const accept = async () => {
    setIsAccepting(true);
    try {
      const league = await acceptInvitation(code);
      toast({ title: `You Now Help Run ${league.name}` });
      swap(leaguePath(league.address));
    } catch (error) {
      console.error("Couldn't accept the invitation", error);
      setIsAccepting(false);
      // Used by someone else first, cancelled or expired.
      if (hasStatus(error, 404)) return reload();
      toast({ title: "Couldn't Accept the Invitation", description: "Please try again.", variant: "destructive" });
    }
  };
  return (
    <Page title={`Help run ${name}`}>
      <p className="mx-auto max-w-md text-xl text-muted-foreground">
        You&apos;ve been invited to be an administrator. You&apos;ll be able to enter results and manage seasons.
      </p>
      <Button className="h-14 px-8 text-lg" disabled={isAccepting} onClick={accept}>
        Become an administrator
      </Button>
      <p className="text-sm text-muted-foreground">This invitation works once.</p>
      <Button variant="ghost" className="h-12 text-base" disabled={isAccepting} onClick={() => swap(leaguePath(address))}>
        Just view the league
      </Button>
    </Page>
  );
}

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex w-full flex-col items-center gap-5 p-4 text-center">
      <ShieldCheck aria-hidden className="h-16 w-16 text-primary" />
      <h1 className="max-w-full text-3xl font-bold wrap-break-word">{title}</h1>
      {children}
    </div>
  );
}
