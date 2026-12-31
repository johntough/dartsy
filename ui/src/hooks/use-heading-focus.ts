import { useEffect, useRef } from "react";

/** Whether nothing useful has the focus: what had it has gone, is in a screen now hidden, or is a dialog on its way out. */
function isFocusLost(): boolean {
  const active = document.activeElement;
  // The screen itself has it when the last one shown had no heading (it was loading).
  return active === null || active === document.body || active.matches("main") || active.closest("[hidden]") !== null || active.closest('[role$="dialog"][data-state="closed"]') !== null;
}

/**
 * Moves the focus to the screen's heading, or to the screen if it has none, when `screen` changes (WCAG 2.4.3). The button
 * that changed the screen has usually gone, which would leave a keyboard or a screen reader back at the top of the page,
 * with nothing said. Not as the page first loads, and never from something that still has the focus.
 */
export function useHeadingFocus(screen: string | number | boolean | null): void {
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    if (!isFocusLost()) return;
    const target = document.querySelector<HTMLElement>("main h1") ?? document.querySelector<HTMLElement>("main");
    if (target === null) return;
    // Focusable by script alone: it's not a stop for Tab.
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }, [screen]);
}
