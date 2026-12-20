import { useSyncExternalStore } from "react";
import { THEME_KEY } from "@/lib/theme-script";

/** The app's colours: light, as it has always been, or dark. Kept on the device, not with the player's profile. */
export type Theme = "light" | "dark";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The theme the page has now: the head script or setTheme put it there. */
function currentTheme(): Theme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

/** Changes the colours straight away, and keeps the choice for the next visit on this device. */
export function setTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  // Native controls (date pickers, scrollbars) follow too.
  root.style.colorScheme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Not kept (storage refused): it still applies until the page is left.
  }
  for (const listener of listeners) listener();
}

/** The theme, and a way to change it. Light when rendered on the server, which can't know. */
export function useTheme(): [Theme, (theme: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => "light" as const);
  return [theme, setTheme];
}
