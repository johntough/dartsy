"use client";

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
}

/** One of a few options, side by side, as the match wizard chooses a starting score. */
export default function Choice({ label, options, value, onChange, className, wrap = false }: ChoiceProps) {
  return (
    <Tabs value={value} onValueChange={onChange}>
      <TabsList aria-label={label} className={cn("grid h-14 w-full gap-1", wrap && "h-auto min-h-14", className)}>
        {options.map((option) => (
          // No panels: the tabs only choose, so aria-controls would point at nothing.
          <TabsTrigger
            key={option}
            value={option}
            className={cn("h-full px-1 text-base", wrap && "whitespace-normal py-2 leading-tight")}
            aria-controls={undefined}
          >
            {option}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
