"use client";

import { LogIn } from "lucide-react";
import { useApp } from "@/components/app-provider";
import BottomNav, { BOTTOM_NAV_HEIGHT } from "@/components/bottom-nav";
import Header from "@/components/header";
import PrivacyLink from "@/components/privacy-link";
import { Button } from "@/components/ui/button";

/** A tab's screen: the header, the screen, and the bottom bar, with room left for it. Signed out, the welcome. */
export default function TabScreen({ children }: { children: React.ReactNode }) {
  const { game, open } = useApp();
  if (!game.isLoggedIn) return <Welcome />;
  return (
    <div className="flex min-h-[100dvh] w-full flex-col bg-secondary">
      <Header
        isLoggedIn
        profile={game.profile}
        onLogin={game.handleLogin}
        onLogout={game.handleLogout}
        onEditProfile={() => open("/profile")}
      />
      <main
        className="flex w-full flex-1 flex-col items-center"
        style={{ paddingBottom: `calc(${BOTTOM_NAV_HEIGHT} + env(safe-area-inset-bottom))` }}
      >
        {children}
      </main>
      <BottomNav />
    </div>
  );
}

/** A full-screen task (a match, a wizard): the screen alone, or the welcome when signed out. */
export function TaskScreen({ children }: { children: React.ReactNode }) {
  const { game } = useApp();
  return game.isLoggedIn ? <>{children}</> : <Welcome />;
}

/** What anyone signed out sees on any screen but Play, which has the welcome page: a prompt to log in. */
export function Welcome() {
  const { game } = useApp();
  return (
    <div className="flex min-h-[100dvh] w-full flex-col items-center bg-secondary">
      <Header
        isLoggedIn={false}
        profile={game.profile}
        onLogin={game.handleLogin}
        onLogout={game.handleLogout}
      />
      <main className="flex flex-grow flex-col items-center justify-center p-4 text-center">
        <div className="space-y-4">
          <img src="/images/dart.png" alt="" className="mx-auto h-24 w-24" />
          <h1 className="text-4xl font-bold">Welcome to Dartsy</h1>
          <p className="mx-auto max-w-md text-xl text-muted-foreground">Please log in to start playing.</p>
          <Button size="lg" onClick={game.handleLogin} className="h-14 px-8 text-lg">
            <LogIn className="mr-2 h-5 w-5" />
            Login
          </Button>
          <div>
            <PrivacyLink />
          </div>
        </div>
      </main>
    </div>
  );
}
