"use client";

import { useEffect, useState } from "react";
import { LogIn, Trophy } from "lucide-react";
import { signInWithRedirect } from "aws-amplify/auth";
import TournamentView from "@/components/tournament-view";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { getAccessToken } from "@/lib/auth";
import { navigate, TOURNAMENTS_HOME } from "@/lib/navigate";
import { saveReturnTo } from "@/lib/return-to";

type Visitor = "checking" | "signedOut" | "signedIn";

/**
 * A tournament's own page, the link that's shared: /tournament?id=<uuid> (spec: tournaments, D15, D17). Anyone signed
 * in sees the draw. Anyone else is asked to sign in first; Cognito returns them to the home page, which sends them
 * back here.
 */
export default function TournamentPage() {
  const { toast } = useToast();
  // Read as the page starts. The server draws the blank "checking" screen, as the browser first does, whatever the ID.
  const [tournamentId] = useState(() =>
    typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get("id") ?? ""),
  );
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

  const signIn = async () => {
    saveReturnTo(window.location.pathname + window.location.search);
    try {
      await signInWithRedirect({ provider: "Google" });
    } catch (error) {
      console.error("Sign-in failed", error);
      toast({ title: "Login Failed", description: "Could not start sign-in. Please try again.", variant: "destructive" });
    }
  };

  if (visitor === "checking") {
    return <div className="min-h-[100dvh] w-full bg-secondary" />;
  }

  if (visitor === "signedOut") {
    return (
      <main className="flex min-h-[100dvh] w-full flex-col items-center justify-center bg-secondary p-4 text-center">
        <div className="space-y-4">
          <Trophy className="mx-auto h-16 w-16 text-primary" />
          <h1 className="text-3xl font-bold">A Dartsy Tournament</h1>
          <p className="mx-auto max-w-md text-xl text-muted-foreground">Log in to see the draw and follow the results.</p>
          <Button size="lg" onClick={signIn} className="h-14 px-8 text-lg">
            <LogIn className="mr-2 h-5 w-5" />
            Login
          </Button>
        </div>
      </main>
    );
  }

  return <TournamentView tournamentId={tournamentId} onBack={() => navigate(TOURNAMENTS_HOME)} />;
}
