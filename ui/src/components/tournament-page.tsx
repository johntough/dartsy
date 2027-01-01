"use client";

import { useEffect, useState } from "react";
import { LogIn, Trophy } from "lucide-react";
import { signInWithRedirect } from "aws-amplify/auth";
import { useSearchParams } from "next/navigation";
import { useApp } from "@/components/app-provider";
import TabScreen from "@/components/tab-screen";
import TournamentView, { LoadedTournament, type TournamentViewProps } from "@/components/tournament-view";
import VisitorScreen from "@/components/visitor-screen";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useTournament } from "@/hooks/use-tournament";
import { getAccessToken } from "@/lib/auth";
import { saveReturnTo } from "@/lib/return-to";
import { administratorsPath, playersPath, statsPath, tournamentPath, watchPath, winnerPath } from "@/lib/tournament";
import { groupPath, tabPath, type TournamentTab } from "@/lib/tournament-groups";

type Visitor = "checking" | "signedOut" | "signedIn";

/**
 * A tournament's own page, the link that's shared: /tournament?id=<uuid> (spec: tournaments, D15, D17), under the
 * Tournaments tab. Anyone signed in sees it, and anyone at all if it's public. Anyone else is asked to sign in first, here
 * rather than on the general welcome: Cognito returns them to Play, which sends them back here.
 */
export default function TournamentPage() {
  const { toast } = useToast();
  const { game, adjust, back, deepen, open } = useApp();
  const query = useSearchParams();
  const tournamentId = query.get("id") ?? "";
  // Whether there's a session, known before the player is loaded: so a visitor with none is asked to log in at once,
  // and one with a session never sees that while they load.
  const [visitor, setVisitor] = useState<Visitor>("checking");

  useEffect(() => {
    getAccessToken().then(
      (token) => setVisitor(token ? "signedIn" : "signedOut"),
      (error) => {
        console.error("Couldn't read the session", error);
        setVisitor("signedOut");
      },
    );
  }, []);

  // Logged out from here: asked to log in again.
  const [wasLoggedIn, setWasLoggedIn] = useState(game.isLoggedIn);
  if (wasLoggedIn !== game.isLoggedIn) {
    setWasLoggedIn(game.isLoggedIn);
    if (!game.isLoggedIn) setVisitor("signedOut");
  }

  const signIn = async (returnTo: string) => {
    saveReturnTo(returnTo);
    try {
      await signInWithRedirect({ provider: "Google" });
    } catch (error) {
      console.error("Sign-in failed", error);
      toast({ title: "Login Failed", description: "Could not start sign-in. Please try again.", variant: "destructive" });
    }
  };

  // A match's stats are over whichever of these pages it was selected on, so its address adds to theirs.
  const stats = query.get("stats");
  const under = new URLSearchParams(query);
  under.delete("stats");
  const underPath = `/tournament?${under}`;

  const places = {
    tab: query.get("tab"),
    group: query.get("group"),
    isWinner: query.get("view") === "winner",
    statsIndex: stats !== null && /^\d{1,4}$/.test(stats) ? Number(stats) : null,
    onStats: (matchIndex: number) => deepen(statsPath(underPath, matchIndex)),
    onBackFromStats: () => back(underPath),
    onTab: (tab: TournamentTab) => adjust(tabPath(tournamentId, tab)),
    onGroup: (group: number) => deepen(groupPath(tournamentId, group)),
    onBackToGroups: () => back(tabPath(tournamentId, "groups")),
    onWinner: () => deepen(winnerPath(tournamentId)),
    onBackToTournament: () => back(tournamentPath(tournamentId)),
  };

  if (game.isLoggedIn) {
    return (
      <TabScreen>
        <TournamentView
          key={tournamentId}
          tournamentId={tournamentId}
          onBack={() => back("/tournaments")}
          onWatch={(matchIndex) => open(watchPath(tournamentId, matchIndex))}
          onAdministrators={() => open(administratorsPath(tournamentId))}
          playerName={game.profile.name ?? ""}
          onPlayers={() => open(playersPath(tournamentId))}
          {...places}
        />
      </TabScreen>
    );
  }

  if (visitor !== "signedOut") return <Blank />;

  // As it stands, without signing in, if it's public (spec: group-tournaments, D31).
  return (
    <VisitedTournament
      key={tournamentId}
      tournamentId={tournamentId}
      onLogIn={() => signIn(`/tournament?${query}`)}
      onWatch={(matchIndex) => signIn(watchPath(tournamentId, matchIndex))}
      {...places}
    />
  );
}

interface VisitedTournamentProps extends Omit<TournamentViewProps, "onBack" | "onWatch" | "onAdministrators" | "onPlayers" | "playerName"> {
  onLogIn: () => void;
  onWatch: (matchIndex: number) => void;
}

/**
 * A tournament for someone who isn't signed in: its page if anyone can view it, and otherwise a prompt to log in, the
 * same whether it's private, not drawn yet or doesn't exist.
 */
function VisitedTournament({ onLogIn, ...view }: VisitedTournamentProps) {
  const loaded = useTournament(view.tournamentId, true);
  if (loaded.state.kind === "loading") return <Blank />;
  if (loaded.state.kind === "notFound") return <LogInPrompt onLogIn={onLogIn} />;
  return (
    <VisitorScreen onLogIn={onLogIn}>
      <LoadedTournament {...view} loaded={loaded} isVisitor />
    </VisitorScreen>
  );
}

const Blank = () => <div className="min-h-[100dvh] w-full bg-secondary" />;

function LogInPrompt({ onLogIn }: { onLogIn: () => void }) {
  return (
    <main className="flex min-h-[100dvh] w-full flex-col items-center justify-center bg-secondary p-4 text-center">
      <div className="space-y-4">
        <Trophy className="mx-auto h-16 w-16 text-primary" />
        <h1 className="text-3xl font-bold">A Dartsy Tournament</h1>
        <p className="mx-auto max-w-md text-xl text-muted-foreground">Log in to register, see the draw and follow the results.</p>
        <Button size="lg" onClick={onLogIn} className="h-14 px-8 text-lg">
          <LogIn className="mr-2 h-5 w-5" />
          Login
        </Button>
      </div>
    </main>
  );
}
