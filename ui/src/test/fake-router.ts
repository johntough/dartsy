import { startTransition, useEffect, useState } from "react";

/*
 * next/navigation for hook and component tests, which run outside a Next app (where the real hooks throw): a history
 * of paths, the current one first, that push, replace and back move through, as the browser's does. As with Next's, a
 * route change renders in a transition: after any state set before it, so a screen opened just after setting state
 * sees it. Mock the module
 * with `vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule)`; the browser tests
 * use Next's own.
 */

// A path's hash, as an invitation's link has, goes in the window's address, where the app reads it.
let entries = ["/"];
let index = 0;
const listeners = new Set<() => void>();

const notify = () => {
  const [path, hash] = current().split("#");
  if (hash !== undefined) {
    entries[index] = path!;
    window.location.hash = hash;
  }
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

// What Next adds to the browser's own: its router follows it. Not for board mode, which only takes the code off its address.
if (typeof window !== "undefined") {
  const replaceState = window.history.replaceState.bind(window.history);
  window.history.replaceState = (state, unused, href) =>
    /^\/(leagues|tournament)/.test(String(href)) ? router.replace(String(href)) : replaceState(state, unused, href);
  window.history.pushState = (_state, _unused, href) => router.push(String(href));
}

export const navigationModule = {
  useRouter: () => router,
  usePathname: () => useLocation().split("?")[0]!,
  /** The only dynamic segment there is: a league's address. */
  useParams: () => ({ address: decodeURIComponent(useLocation().split("?")[0]!.split("/")[2] ?? "") }),
  useSearchParams: () => new URLSearchParams(useLocation().split("?")[1] ?? ""),
};
