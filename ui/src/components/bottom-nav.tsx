"use client";

import { BarChart3, Crosshair, ListOrdered, Target, Trophy } from "lucide-react";
import { usePathname } from "next/navigation";
import { useApp } from "@/components/app-provider";
import { type TabId, TABS, tabHref, tabOf } from "@/lib/tabs";
import { cn } from "@/lib/utils";

const ICONS: Record<TabId, typeof Target> = {
  play: Target,
  practice: Crosshair,
  tournaments: Trophy,
  leagues: ListOrdered,
  stats: BarChart3,
};

/** The bar's height, without the safe area beneath it: screens leave this much room (tab-screen.tsx). */
export const BOTTOM_NAV_HEIGHT = "4rem";

/**
 * The bottom navigation bar, as native apps have it: Play, Practice, Tournaments, Leagues and Stats, each a route
 * (lib/tabs.ts). A tab returns to where it was; the tab showing returns to its start. Links, not ARIA tabs: each opens a page.
 * Padded for the iPhone's home indicator. "Tournaments" only just fits a fifth of a small phone, so labels are smaller there.
 */
export default function BottomNav() {
  const pathname = usePathname();
  const { tabLocations, switchTab } = useApp();
  const current = tabOf(pathname);

  return (
    <nav
      aria-label="Sections"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-card pb-[env(safe-area-inset-bottom)] text-card-foreground shadow-[0_-2px_8px_rgba(0,0,0,0.06)]"
    >
      <ul className="mx-auto flex max-w-2xl">
        {TABS.map((tab) => {
          const Icon = ICONS[tab.id];
          const href = tabHref(tab, current, tabLocations);
          const isCurrent = tab.id === current;
          return (
            <li key={tab.id} className="min-w-0 flex-1">
              <a
                href={href}
                aria-current={isCurrent ? "page" : undefined}
                onClick={(event) => {
                  // A new tab or window, as with any link.
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  switchTab(href);
                }}
                style={{ height: BOTTOM_NAV_HEIGHT }}
                className={cn(
                  "flex flex-col items-center justify-center gap-1 text-[10px] font-medium min-[360px]:text-[11px] min-[390px]:text-xs focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:text-sm",
                  isCurrent ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className={cn("h-6 w-6", isCurrent && "stroke-[2.5]")} aria-hidden />
                {tab.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
