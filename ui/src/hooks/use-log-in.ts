"use client";

import { useApp } from "@/components/app-provider";
import { saveReturnTo } from "@/lib/return-to";

/** Signs a visitor in, returning them to a page of this site afterwards (lib/return-to.ts). */
export function useLogIn(): (returnTo: string) => void {
  const { game } = useApp();
  return (returnTo) => {
    saveReturnTo(returnTo);
    void game.handleLogin();
  };
}
