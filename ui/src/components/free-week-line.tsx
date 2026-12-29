import { Coffee } from "lucide-react";
import type { FreeWeek, Team } from "@/lib/league";

interface FreeWeekLineProps {
  week: FreeWeek;
  teams: readonly Team[];
}

/** What a free week says: a break's title and description, or whose week off it is (spec: leagues, D47). */
export default function FreeWeekLine({ week, teams }: FreeWeekLineProps) {
  if (week.kind === "team") {
    return (
      <span className="min-w-0 flex-1 py-2 wrap-break-word">
        {teams.find((team) => team.teamId === week.teamId)!.name} <span className="text-muted-foreground">· Free week</span>
      </span>
    );
  }
  return (
    <div className="flex min-w-0 flex-1 items-start gap-3 py-2">
      <Coffee aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold wrap-break-word">{week.title}</p>
        <p className="text-sm text-muted-foreground">Free week</p>
        {week.description !== "" && <p className="whitespace-pre-line pt-1 text-sm wrap-break-word">{week.description}</p>}
      </div>
    </div>
  );
}
