"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { hasStatus } from "@/lib/api-request";

export type Reloadable<T> = { kind: "loading" } | { kind: "notFound" } | { kind: "error" } | { kind: "ready"; value: T };

/**
 * Something loaded from the server that can then be changed or read again. `load` must keep one identity (useCallback):
 * another is something else, loaded afresh; null is nothing yet. `reload` reads it again, leaving what's showing if that
 * fails. `show` is for what a change returned: a read that started before it can't put the older copy back.
 */
export function useReloadable<T>(load: (() => Promise<T>) | null) {
  const [loaded, setLoaded] = useState<{ load: typeof load; state: Reloadable<T> }>({ load, state: { kind: "loading" } });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    if (load === null) return;
    const request = ++latest.current;
    try {
      const value = await load();
      if (request === latest.current) setLoaded({ load, state: { kind: "ready", value } });
    } catch (error) {
      console.error("Couldn't load it", error);
      if (request !== latest.current) return;
      setLoaded((current) => {
        if (hasStatus(error, 404)) return { load, state: { kind: "notFound" } };
        const isShowing = current.load === load && current.state.kind === "ready";
        return isShowing ? current : { load, state: { kind: "error" } };
      });
    }
  }, [load]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const show = useCallback(
    (value: T) => {
      latest.current++;
      setLoaded({ load, state: { kind: "ready", value } });
    },
    [load],
  );

  const retry = () => {
    setLoaded({ load, state: { kind: "loading" } });
    void reload();
  };
  const state: Reloadable<T> = loaded.load === load ? loaded.state : { kind: "loading" };
  return { state, reload, show, retry };
}

/** Reads again whenever the page is come back to, as when a phone is picked up: `reload` must keep one identity. */
export function useReloadOnReturn(reload: () => void): void {
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", onReturn);
    return () => document.removeEventListener("visibilitychange", onReturn);
  }, [reload]);
}
