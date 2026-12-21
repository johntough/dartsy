"use client";

import { Bot } from "lucide-react";

/** "Throwing…" while the bot takes its turn; nothing otherwise. */
export default function BotThrow({ isThrowing }: { isThrowing: boolean }) {
  return (
    <p className="mr-auto flex min-w-0 items-center gap-1.5 text-base font-semibold text-muted-foreground" aria-live="polite">
      {isThrowing && (
        <>
          {/* Only the icon pulses: faded, the words would be too faint to read. And not at all with reduced motion. */}
          <Bot className="h-5 w-5 shrink-0 motion-safe:animate-pulse" aria-hidden />
          <span>Throwing…</span>
        </>
      )}
    </p>
  );
}
