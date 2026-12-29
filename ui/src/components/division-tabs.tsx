"use client";

import { divisionName, type DivisionNames } from "@/lib/division-names";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface DivisionTabsProps {
  count: number;
  names: DivisionNames;
  /** What's being chosen, for a page with more than one of these. */
  label?: string;
  /** 1 is the top. */
  division: number;
  onChange: (division: number) => void;
}

/** Which division is showing. Nothing for a league with only one. */
export default function DivisionTabs({ count, names, label = "Division", division, onChange }: DivisionTabsProps) {
  if (count === 1) return null;
  if (names?.some((name) => name.trim() !== "")) {
    // Names are any length, so they take as many rows as they need.
    return (
      <Tabs value={String(division)} onValueChange={(value) => onChange(Number(value))}>
        <TabsList aria-label={label} className="flex h-auto w-full flex-wrap gap-1">
          {Array.from({ length: count }, (_, index) => (
            <TabsTrigger key={index} value={String(index + 1)} className="h-12 flex-auto px-3 text-base" aria-controls={undefined}>
              {divisionName(names, index + 1)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    );
  }
  // "Division 1" five times is too wide for a phone, so then it's the number alone, after the word.
  const isShort = count > 3;
  return (
    <Tabs value={String(division)} onValueChange={(value) => onChange(Number(value))} className="flex items-center gap-3">
      {isShort && <span className="shrink-0 text-lg font-medium">Division</span>}
      <TabsList aria-label={label} className="grid h-14 w-full gap-1" style={{ gridTemplateColumns: `repeat(${count}, 1fr)` }}>
        {Array.from({ length: count }, (_, index) => (
          // No panels: the tabs only choose, so aria-controls would point at nothing.
          <TabsTrigger key={index} value={String(index + 1)} className="h-full px-1 text-base" aria-controls={undefined}>
            <span className={isShort ? "sr-only" : undefined}>Division&nbsp;</span>
            {index + 1}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
