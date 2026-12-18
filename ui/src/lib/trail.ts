/*
 * What's behind the screen showing, so a screen's own Back goes to the one it was opened from. The browser's history
 * alone can't say: the bottom bar returns a tab to the screen it was at (lib/tabs.ts), with the tab just left behind
 * it, and after signing in from a shared link there's nothing of the app behind it at all.
 */

export interface Trail {
  /**
   * The history's last entries, oldest first, ending with the screen showing: only those each opened from the one
   * before, so the browser's Back is right whenever there's more than one.
   */
  readonly entries: readonly string[];
  /** The screen each was last opened from, for a Back when the history's last entry isn't it. */
  readonly openedFrom: Readonly<Record<string, string>>;
}

const showing = (trail: Trail) => trail.entries.at(-1)!;

export function startTrail(location: string): Trail {
  return { entries: [location], openedFrom: {} };
}

/** A screen opened from the one showing. */
export function opened(trail: Trail, location: string): Trail {
  const from = showing(trail);
  if (from === location) return trail;
  return { entries: [...trail.entries, location], openedFrom: { ...trail.openedFrom, [location]: from } };
}

/** A screen shown in place of the one showing: its Back goes where that one's would have. */
export function swapped(trail: Trail, location: string): Trail {
  const from = trail.openedFrom[showing(trail)];
  return {
    entries: [...trail.entries.slice(0, -1), location],
    openedFrom: from === undefined ? trail.openedFrom : { ...trail.openedFrom, [location]: from },
  };
}

/** A tab's screen, from the bottom bar: not opened from the one showing. */
export function switchedTab(trail: Trail, location: string): Trail {
  return { ...trail, entries: [location] };
}

/**
 * The screen now showing. Already the trail's last if the app went there; if not, the browser's buttons did: Back along
 * the trail, or somewhere that what's behind isn't known.
 */
export function arrived(trail: Trail, location: string): Trail {
  if (showing(trail) === location) return trail;
  if (trail.entries.at(-2) === location) return { ...trail, entries: trail.entries.slice(0, -1) };
  return { ...trail, entries: [location] };
}

/** Where a screen's Back goes: the browser's Back, or a screen to show in this one's place. */
export function backFrom(trail: Trail, fallback: string): "history" | { swap: string } {
  return trail.entries.length > 1 ? "history" : { swap: trail.openedFrom[showing(trail)] ?? fallback };
}
