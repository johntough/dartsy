"use client";

import { useEffect } from "react";

/**
 * Keeps the screen on while `active`, where the browser can. The browser lets go of the lock whenever the page is
 * hidden, so it's asked for again each time the page comes back.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let isOver = false;

    const request = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const granted = await navigator.wakeLock.request("screen");
        if (isOver) await granted.release();
        else lock = granted;
      } catch (error) {
        // Refused, such as to save a low battery: the screen just goes off as usual.
        console.warn("Couldn't keep the screen on", error);
      }
    };

    void request();
    document.addEventListener("visibilitychange", request);
    return () => {
      isOver = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release().catch(() => {});
    };
  }, [active]);
}
