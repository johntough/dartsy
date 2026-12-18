"use client";

import { useCallback, useEffect, useState } from "react";

export type Loaded<T> = { kind: "loading" } | { kind: "error" } | { kind: "ready"; value: T };

/** Loads something once when it's shown, and again when asked to. `load` must keep one identity (useCallback). */
export function useLoaded<T>(load: () => Promise<T>): { state: Loaded<T>; retry: () => void } {
  const [state, setState] = useState<Loaded<T>>({ kind: "loading" });
  // Each attempt loads it; trying again starts another.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    load().then(
      (value) => current && setState({ kind: "ready", value }),
      (error) => {
        console.error("Couldn't load it", error);
        if (current) setState({ kind: "error" });
      },
    );
    return () => {
      current = false;
    };
  }, [load, attempt]);

  const retry = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  return { state, retry };
}
