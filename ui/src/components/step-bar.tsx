"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

interface StepBarProps {
  step: number;
  of: number;
  /** What this step asks for ("Opponent"). */
  name: string;
}

/**
 * Where a wizard is: a bar per step, filled up to this one, and the step in words beneath. Going to another step moves the
 * focus to the words, so a screen reader says them and carries on from there, not from a button at the bottom.
 */
export default function StepBar({ step, of, name }: StepBarProps) {
  const words = useRef<HTMLParagraphElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    words.current?.focus();
  }, [step]);

  return (
    <div className="px-4 sm:px-6">
      <div aria-hidden className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${of}, 1fr)` }}>
        {Array.from({ length: of }, (_, i) => (
          <span key={i} className={cn("h-1.5 rounded-full", i < step ? "bg-primary" : "bg-muted")} />
        ))}
      </div>
      <p ref={words} tabIndex={-1} className="mt-2 text-sm text-muted-foreground">{`Step ${step} of ${of}: ${name}`}</p>
    </div>
  );
}
