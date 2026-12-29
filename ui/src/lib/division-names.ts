import { PRINTABLE } from "@/lib/tournament-names";

/*
 * What divisions are called (spec: leagues, D52): Gold and Silver, say, or by number if they've no name of their own.
 */

export const DIVISION_NAME_MAX_LENGTH = 20;

/** Each division's, Division 1 first, empty for one with none. Undefined if there have never been any. */
export type DivisionNames = readonly string[] | undefined;

/** "Gold", or "Division 1". */
export function divisionName(names: DivisionNames, division: number): string {
  return names?.[division - 1]?.trim() || `Division ${division}`;
}

/** Several in a sentence: "Division 2", "Divisions 1 and 3" or "Gold and Division 3". */
export function listDivisions(names: DivisionNames, divisions: readonly number[]): string {
  const list = (items: string[]) => new Intl.ListFormat("en-GB").format(items);
  const isNumbered = divisions.every((division) => divisionName(names, division) === `Division ${division}`);
  return isNumbered && divisions.length > 1 ? `Divisions ${list(divisions.map(String))}` : list(divisions.map((division) => divisionName(names, division)));
}

/** Why some divisions can't be called these, or null if they can. No two can look the same, numbers included. */
export function divisionNamesProblem(names: readonly string[]): string | null {
  const shown = names.map((_, index) => divisionName(names, index + 1));
  if (shown.some((name) => name.length > DIVISION_NAME_MAX_LENGTH)) return `Division names can be at most ${DIVISION_NAME_MAX_LENGTH} characters`;
  if (!shown.every((name) => PRINTABLE.test(name))) return "Names can't contain special characters";
  const again = shown.find((name, index) => shown.findIndex((other) => other.toLowerCase() === name.toLowerCase()) !== index);
  return again === undefined ? null : `Two divisions are called ${again}`;
}
