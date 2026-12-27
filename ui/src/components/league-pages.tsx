"use client";

import type { ReactNode } from "react";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { useApp } from "@/components/app-provider";
import Header from "@/components/header";
import LeagueAdministrators from "@/components/league-administrators";
import LeagueHome from "@/components/league-home";
import LeagueJoin from "@/components/league-join";
import LeagueList from "@/components/league-list";
import TabScreen from "@/components/tab-screen";
import { leaguePath } from "@/lib/league";
import type { LeagueList as List } from "@/lib/league-requests";
import { saveReturnTo } from "@/lib/return-to";

const isList = (value: string | null): value is List => value === "active" || value === "finished" || value === "mine";

/** The Leagues tab (/leagues): which list is showing is in the address, so Back from a league returns to it. */
export function LeaguesScreen() {
  const { adjust, open } = useApp();
  const list = useSearchParams().get("list");
  return (
    <TabScreen>
      <LeagueList
        list={isList(list) ? list : "active"}
        onList={(chosen) => adjust(`/leagues?list=${chosen}`)}
        onOpen={(address) => open(leaguePath(address))}
        onCreate={() => open("/leagues/new")}
      />
    </TabScreen>
  );
}

/** Signs a visitor in, returning them to a page of this site afterwards (lib/return-to.ts). */
function useLogIn(): (returnTo: string) => void {
  const { game } = useApp();
  return (returnTo) => {
    saveReturnTo(returnTo);
    void game.handleLogin();
  };
}

/** A page for someone who isn't signed in: a way to, and no bottom bar. */
function VisitorScreen({ onLogIn, children }: { onLogIn: () => void; children: ReactNode }) {
  const { game } = useApp();
  return (
    <div className="flex min-h-[100dvh] w-full flex-col bg-secondary">
      <Header isLoggedIn={false} showsLogin profile={game.profile} onLogin={onLogIn} onLogout={game.handleLogout} />
      <main className="flex w-full flex-1 flex-col items-center">{children}</main>
    </div>
  );
}

const Blank = () => <div className="min-h-[100dvh] w-full bg-secondary" />;

/**
 * A league's own page (/leagues/<address>), the app's first that anyone can see (spec: leagues, D31, D34, D38). Nothing until
 * it's known whether they're signed in, so that a player never sees a visitor's page for a moment.
 */
export function LeagueScreen() {
  const { game, isUserKnown } = useApp();
  const address = useParams<{ address: string }>().address;
  const path = usePathname();
  const query = useSearchParams().toString();
  const logIn = useLogIn();
  if (game.isLoggedIn) {
    return (
      <TabScreen>
        <LeagueHome key={address} address={address} isSignedIn onLogIn={logIn} />
      </TabScreen>
    );
  }
  if (!isUserKnown) return <Blank />;
  return (
    <VisitorScreen onLogIn={() => logIn(query === "" ? path : `${path}?${query}`)}>
      <LeagueHome key={address} address={address} isSignedIn={false} onLogIn={logIn} />
    </VisitorScreen>
  );
}

/** Who runs a league (/leagues/<address>/administrators). */
export function AdministratorsScreen() {
  const address = useParams<{ address: string }>().address;
  return (
    <TabScreen>
      <LeagueAdministrators key={address} address={address} />
    </TabScreen>
  );
}

/** An invitation to run a league (/leagues/join#<code>). */
export function JoinLeagueScreen() {
  const { game, isUserKnown, open } = useApp();
  const logIn = useLogIn();
  if (!game.isLoggedIn && !isUserKnown) return <Blank />;
  return (
    <div className="flex min-h-[100dvh] w-full flex-col bg-secondary">
      <Header
        isLoggedIn={game.isLoggedIn}
        showsLogin
        profile={game.profile}
        onLogin={() => logIn(`/leagues/join${window.location.hash}`)}
        onLogout={game.handleLogout}
        onEditProfile={() => open("/profile")}
      />
      <main className="flex flex-1 flex-col items-center justify-center">
        <LeagueJoin isSignedIn={game.isLoggedIn} onLogIn={logIn} />
      </main>
    </div>
  );
}
