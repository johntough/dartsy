import type { ReactNode } from "react";
import { useApp } from "@/components/app-provider";
import Header from "@/components/header";

/** A page for someone who isn't signed in: a way to, and no bottom bar. */
export default function VisitorScreen({ onLogIn, children }: { onLogIn: () => void; children: ReactNode }) {
  const { game } = useApp();
  return (
    <div className="flex min-h-[100dvh] w-full flex-col bg-secondary">
      <Header isLoggedIn={false} showsLogin profile={game.profile} onLogin={onLogIn} onLogout={game.handleLogout} />
      <main className="flex w-full flex-1 flex-col items-center">{children}</main>
    </div>
  );
}
