import { startTransition, useEffect, useState } from "react";

/*
 * next/navigation for hook and component tests, which run outside a Next app (where the real hooks throw): a history
 * of paths, the current one first, that push, replace and back move through, as the browser's does. As with Next's, a
 * route change renders in a transition: after any state set before it, so a screen opened just after setting state
 * sees it. Mock the module
 * with `vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule)`; the browser tests
 * use Next's own.
 */

let entries = ["/"];
let index = 0;
const listeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const current = () => entries[index]!;

export const router = {
  /** The path and query the app is at, as `/tournaments/venue?key=x`. */
  get location(): string {
    return current();
  },
  /** Every path the app has been at that Back would return to, oldest first, ending with the current one. */
  get history(): string[] {
    return entries.slice(0, index + 1);
  },
  push: (href: string) => {
    entries = [...entries.slice(0, index + 1), href];
    index = entries.length - 1;
    notify();
  },
  replace: (href: string) => {
    entries = [...entries.slice(0, index), href];
    notify();
  },
  back: () => {
    if (index > 0) index--;
    notify();
  },
  forward: () => {},
  refresh: () => {},
  prefetch: () => {},
  /** Starts again at `href`, with no history. */
  reset: (href = "/") => {
    entries = [href];
    index = 0;
    notify();
  },
};

function useLocation(): string {
  const [location, setLocation] = useState(current);
  useEffect(() => {
    const update = () => startTransition(() => setLocation(current()));
    update();
    return subscribe(update);
  }, []);
  return location;
}

export const navigationModule = {
  useRouter: () => router,
  usePathname: () => useLocation().split("?")[0]!,
  useSearchParams: () => new URLSearchParams(useLocation().split("?")[1] ?? ""),
};
