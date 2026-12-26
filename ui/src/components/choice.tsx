"use client";

import { Lock } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

interface ChoiceProps {
  label: string;
  options: string[];
  value: string;
  onChange: (value: string) => void;
  className: string;
  /** Longer options: each may wrap onto two lines. */
  wrap?: boolean;
  /** Options shown, with a padlock, that can't be chosen: reserved for admin users. */
  locked?: string[];
}

/** One of a few options, side by side, as the match wizard chooses a starting score. */
export default function Choice({ label, options, value, onChange, className, wrap = false, locked = [] }: ChoiceProps) {
  return (
    <Tabs value={value} onValueChange={onChange}>
      <TabsList aria-label={label} className={cn("grid h-14 w-full gap-1", wrap && "h-auto min-h-14", className)}>
        {options.map((option) => (
          // No panels: the tabs only choose, so aria-controls would point at nothing.
          <TabsTrigger
            key={option}
            value={option}
            disabled={locked.includes(option)}
            className={cn("h-full px-1 text-base", wrap && "whitespace-normal py-2 leading-tight")}
            aria-controls={undefined}
          >
            {locked.includes(option) ? (
              <span className="flex flex-col items-center gap-1">
                <Lock aria-hidden className="size-4" />
                {option}
                <span className="sr-only"> (reserved for admin users)</span>
              </span>
            ) : (
              option
            )}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
