"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { Card, CardContent, CardFooter } from "@/components/ui/card";

interface TaskCardProps {
  /** The heading, and a wizard's step bar. */
  heading: ReactNode;
  children: ReactNode;
  /** The buttons, always in view, with anything said above them. */
  footer: ReactNode;
  /** Above the buttons: what's still to do, or what just happened. */
  note?: ReactNode;
  /** While it's being saved, nothing in it can be changed. */
  isBusy?: boolean;
  /** A wizard's step: each starts at its top. */
  step?: number;
  /** In a dialog over a page, which has the main landmark already. */
  isDialog?: boolean;
}

/** A full-screen task's card, one screen high: its contents scroll, its buttons stay at the bottom. */
export default function TaskCard({ heading, children, footer, note, isBusy = false, step, isDialog = false }: TaskCardProps) {
  const scroller = useRef<HTMLDivElement>(null);
  // Not by a key on the step, which would replace the step bar as it takes the focus.
  useEffect(() => {
    if (scroller.current !== null) scroller.current.scrollTop = 0;
  }, [step]);
  const Frame = isDialog ? "div" : "main";
  return (
    <Frame className="flex h-[100dvh] w-full flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden shadow-2xl">
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" inert={isBusy}>
          {heading}
          <CardContent className="px-4 pt-5 sm:px-6">{children}</CardContent>
        </div>
        <div className="shrink-0 border-t bg-background">
          {note}
          <CardFooter className="flex justify-between gap-3 p-4 sm:p-6">{footer}</CardFooter>
        </div>
      </Card>
    </Frame>
  );
}

/** The buttons' size in the footer. */
export const TASK_BUTTON = "h-14 px-5 text-lg sm:px-8";

/** What's still to do before going on, above the buttons. */
export function TaskNote({ children }: { children: ReactNode }) {
  return (
    <div className="px-4 pt-3 text-sm text-muted-foreground sm:px-6" aria-live="polite">
      {children}
    </div>
  );
}
