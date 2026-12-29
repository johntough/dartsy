import { dateProblem, type MatchDay, teamChoices } from "@/lib/fixtures";
import { FREE_WEEK_TITLE_MAX_LENGTH, type FreeWeek, type Team } from "@/lib/league";
import { cleanDescription } from "@/lib/league-setup";
import { PRINTABLE } from "@/lib/tournament-names";

/*
 * Free weeks, being entered (spec: leagues, D47): a break for everyone in a division, with a title and perhaps a
 * description, or one team's week off.
 */

/** One without its ID. A team's is empty until it's chosen. */
export type FreeWeekInputs =
  | { kind: "break"; date: string; title: string; description: string }
  | { kind: "team"; date: string; teamId: string };

/** Whether it can be saved yet: a date it can have, and a title or a team. */
export function isFreeWeek(inputs: FreeWeekInputs, startDate: string): boolean {
  if (dateProblem(inputs.date, startDate) !== null) return false;
  if (inputs.kind === "team") return inputs.teamId !== "";
  const title = inputs.title.trim();
  return title.length <= FREE_WEEK_TITLE_MAX_LENGTH && PRINTABLE.test(title);
}

export function toFreeWeek(freeWeekId: string, inputs: FreeWeekInputs): FreeWeek {
  if (inputs.kind === "team") return { ...inputs, freeWeekId };
  return { ...inputs, freeWeekId, title: inputs.title.trim(), description: cleanDescription(inputs.description) };
}

/** Whether a team has a free week on a date already. */
export function isFreeOn(freeWeeks: readonly FreeWeek[], teamId: string, date: string): boolean {
  // Stryker disable next-line ConditionalExpression: a break has no team to match, so the kind is only checked for its type.
  return freeWeeks.some((week) => week.kind === "team" && week.teamId === teamId && week.date === date);
}

/**
 * The one team without a match on a date, as an odd number of them leaves, whose free week can then be added at once.
 * None while more are still to be entered, or once it's been added.
 */
export function teamLeftOver({ date, fixtures, freeWeeks }: MatchDay, teams: readonly Team[]): Team | undefined {
  const { free } = teamChoices(teams, fixtures, date);
  const [team, ...others] = free.filter(({ teamId }) => !isFreeOn(freeWeeks, teamId, date));
  return others.length === 0 && fixtures.length > 0 ? team : undefined;
}

/** "Christmas break", or "Crown's free week". */
export function freeWeekName(week: FreeWeek, teams: readonly Team[]): string {
  return week.kind === "break" ? week.title : `${teams.find((team) => team.teamId === week.teamId)!.name}'s free week`;
}
