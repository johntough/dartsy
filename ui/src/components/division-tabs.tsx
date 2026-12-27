"use client";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface DivisionTabsProps {
  count: number;
  /** 1 is the top. */
  division: number;
  onChange: (division: number) => void;
}

/** Which division is showing. Nothing for a league with only one. */
export default function DivisionTabs({ count, division, onChange }: DivisionTabsProps) {
  if (count === 1) return null;
  // "Division 1" five times is too wide for a phone, so then it's the number alone, after the word.
  const isShort = count > 3;
  return (
    <Tabs value={String(division)} onValueChange={(value) => onChange(Number(value))} className="flex items-center gap-3">
      {isShort && <span className="shrink-0 text-lg font-medium">Division</span>}
      <TabsList aria-label="Division" className="grid h-14 w-full gap-1" style={{ gridTemplateColumns: `repeat(${count}, 1fr)` }}>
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
