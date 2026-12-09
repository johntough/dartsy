"use client";

import { Bot } from "lucide-react";

/** "Throwing…" while the bot takes its turn; nothing otherwise. */
export default function BotThrow({ isThrowing }: { isThrowing: boolean }) {
  return (
    <p className="mr-auto flex min-w-0 items-center gap-1.5 text-base font-semibold text-muted-foreground" aria-live="polite">
      {isThrowing && (
        <>
          <Bot className="h-5 w-5 shrink-0 animate-pulse" aria-hidden />
          <span className="animate-pulse">Throwing…</span>
        </>
      )}
    </p>
  );
}
