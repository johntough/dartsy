"use client";

import { type ReactNode, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { ShieldCheck } from "lucide-react";
import { useApp } from "@/components/app-provider";
import Header from "@/components/header";
import { Loading, LoadFailed } from "@/components/load-state";
import { Button } from "@/components/ui/button";
import { useLogIn } from "@/hooks/use-log-in";
import { useReloadable } from "@/hooks/use-reloadable";
import { useToast } from "@/hooks/use-toast";
import { hasStatus } from "@/lib/api-request";

/** What someone's invited to run, and where its page is. */
export interface Invited {
  name: string;
  path: string;
}

/** What differs between an invitation to run a league and one to run a tournament. */
export interface InvitationKind {
  what: "league" | "tournament";
  /** The page's own path: the code follows its #. */
  joinPath: string;
  /** Before they're signed in, when it can't say which. */
  title: string;
  welcome: string;
  /** What accepting it lets them do. */
  offer: string;
  /** Where to find all of them. */
  listPath: string;
  check: (code: string) => Promise<Invited & { isAdministrator: boolean }>;
  accept: (code: string) => Promise<Invited>;
}

const onHashChange = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};

/**
 * An invitation's link, /leagues/join#<code> or /tournaments/join#<code> (spec: leagues, D42, D43; group-tournaments, D52,
 * D53). Only the button uses it up: opening the link doesn't, so neither does a chat app's preview of it, nor a look before
 * signing up. Nothing until it's known whether they're signed in.
 */
export default function InvitationScreen({ kind }: { kind: InvitationKind }) {
  const { game, isUserKnown, open } = useApp();
  const logIn = useLogIn();
  // Only the browser knows it: it's never sent to the site.
  const code = useSyncExternalStore(onHashChange, () => window.location.hash.slice(1), () => null);
  if (!game.isLoggedIn && !isUserKnown) return <div className="min-h-[100dvh] w-full bg-secondary" />;
  const comeBack = () => logIn(`${kind.joinPath}#${code}`);
  return (
    <div className="flex min-h-[100dvh] w-full flex-col bg-secondary">
      <Header
        isLoggedIn={game.isLoggedIn}
        showsLogin
        profile={game.profile}
        onLogin={comeBack}
        onLogout={game.handleLogout}
        onEditProfile={() => open("/profile")}
      />
      <main className="flex flex-1 flex-col items-center justify-center">
        {code !== null && game.isLoggedIn && <Invitation key={code} kind={kind} code={code} />}
        {code !== null && !game.isLoggedIn && (
          <Page title={kind.title}>
            <p className="mx-auto max-w-md text-xl text-muted-foreground">{kind.welcome}</p>
            <Button className="h-14 px-8 text-lg" onClick={comeBack}>
              Log in or sign up
            </Button>
          </Page>
        )}
      </main>
    </div>
  );
}

function Invitation({ kind, code }: { kind: InvitationKind; code: string }) {
  const { swap } = useApp();
  const { toast } = useToast();
  const load = useCallback(() => kind.check(code), [kind, code]);
  const { state, reload, retry } = useReloadable(load);
  const [isAccepting, setIsAccepting] = useState(false);

  // They run it already: there's nothing to accept, and the invitation stays unused.
  const ownPath = state.kind === "ready" && state.value.isAdministrator ? state.value.path : null;
  useEffect(() => {
    if (ownPath !== null) swap(ownPath);
  }, [ownPath, swap]);

  if (state.kind === "loading" || ownPath !== null) return <Loading what="the invitation" />;
  if (state.kind === "error") return <LoadFailed text="The invitation couldn't be checked." onRetry={retry} />;
  if (state.kind === "notFound") {
    return (
      <Page title="This invitation can't be used">
        <p className="mx-auto max-w-md text-xl text-muted-foreground">Ask for a new one.</p>
        <Button variant="outline" className="h-14 px-8 text-lg" onClick={() => swap(kind.listPath)}>
          See all {kind.what}s
        </Button>
      </Page>
    );
  }

  const { name, path } = state.value;
  const accept = async () => {
    setIsAccepting(true);
    try {
      const accepted = await kind.accept(code);
      toast({ title: `You Now Help Run ${accepted.name}` });
      swap(accepted.path);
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
        You&apos;ve been invited to be an administrator. You&apos;ll be able to {kind.offer}.
      </p>
      <Button className="h-14 px-8 text-lg" disabled={isAccepting} onClick={accept}>
        Become an administrator
      </Button>
      <p className="text-sm text-muted-foreground">This invitation works once.</p>
      <Button variant="ghost" className="h-12 text-base" disabled={isAccepting} onClick={() => swap(path)}>
        Just view the {kind.what}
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
