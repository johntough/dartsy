import { cn } from "@/lib/utils";

interface StepBarProps {
  step: number;
  of: number;
  /** What this step asks for ("Opponent"). */
  name: string;
}

/** Where a wizard is: a bar per step, filled up to this one, and the step in words beneath. */
export default function StepBar({ step, of, name }: StepBarProps) {
  return (
    <div className="px-4 sm:px-6">
      <div aria-hidden className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${of}, 1fr)` }}>
        {Array.from({ length: of }, (_, i) => (
          <span key={i} className={cn("h-1.5 rounded-full", i < step ? "bg-primary" : "bg-muted")} />
        ))}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{`Step ${step} of ${of}: ${name}`}</p>
    </div>
  );
}
