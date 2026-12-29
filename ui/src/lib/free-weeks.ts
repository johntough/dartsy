import { dateProblem } from "@/lib/fixtures";
import { FREE_WEEK_TITLE_MAX_LENGTH, type FreeWeek, type Team } from "@/lib/league";
import { cleanDescription } from "@/lib/league-setup";
import { PRINTABLE } from "@/lib/tournament-names";

/*
 * Free weeks, being entered (spec: leagues, D47): a break for everyone in a division, with a title and perhaps a
 * description, or one team's week off.
 */

/** Everything the form asks for, whichever kind it is: what doesn't apply is kept in case it's changed back. */
export interface FreeWeekInputs {
  date: string;
  /** Empty for everyone. */
  teamId: string;
  title: string;
  description: string;
}

export function inputsFrom(week: FreeWeek): FreeWeekInputs {
  const { date } = week;
  return week.kind === "team"
    ? { date, teamId: week.teamId, title: "", description: "" }
    : { date, teamId: "", title: week.title, description: week.description };
}

/** Whether it can be saved yet: a date it can have, and for a break, a title. */
export function isFreeWeek({ date, teamId, title }: FreeWeekInputs, startDate: string): boolean {
  if (dateProblem(date, startDate) !== null) return false;
  const trimmed = title.trim();
  return teamId !== "" || (trimmed.length <= FREE_WEEK_TITLE_MAX_LENGTH && PRINTABLE.test(trimmed));
}

export function toFreeWeek(freeWeekId: string, { date, teamId, title, description }: FreeWeekInputs): FreeWeek {
  return teamId === ""
    ? { kind: "break", freeWeekId, date, title: title.trim(), description: cleanDescription(description) }
    : { kind: "team", freeWeekId, date, teamId };
}

/** "Christmas break", or "Crown's free week". */
export function freeWeekName(week: FreeWeek, teams: readonly Team[]): string {
  return week.kind === "break" ? week.title : `${teams.find((team) => team.teamId === week.teamId)!.name}'s free week`;
}
