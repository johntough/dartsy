import { NAME_MAX_LENGTH } from "@/lib/name-input";
import { MAX_PLAYERS } from "@/lib/tournament";

/*
 * The rules for a tournament's player names (spec: tournaments, D3, D4), as match-engine checks them: trimmed, 1-24
 * printable characters, not "Bye" (the empty slot), and no two the same ignoring case. Checked as they're typed, so
 * the draw is never refused for a name.
 */

/** Letters, digits, spaces and punctuation: no control or invisible formatting characters. */
export const PRINTABLE = /^[^\p{C}]+$/u;

/**
 * Why a name can't be added, or null if it can. `others` are the names already in the list, which can have `max`, and
 * `registered` those who have put themselves down but aren't in it (spec: tournament-registration, D2).
 */
export function nameProblem(name: string, others: readonly string[], max = MAX_PLAYERS, registered?: readonly string[]): string | null {
  const trimmed = name.trim();
  if (trimmed === "") return "Enter a name";
  if (trimmed.length > NAME_MAX_LENGTH) return `Names can be at most ${NAME_MAX_LENGTH} characters`;
  if (!PRINTABLE.test(trimmed)) return "Names can't contain special characters";
  if (trimmed.toLowerCase() === "bye") return '"Bye" is kept for empty slots in the draw';
  const isIn = (names?: readonly string[]) => names?.some((other) => other.toLowerCase() === trimmed.toLowerCase());
  if (isIn(others)) return `${trimmed} is already in the list`;
  if (isIn(registered)) return `${trimmed} has registered: confirm them instead`;
  if (others.length >= max) return `${max === MAX_PLAYERS ? "A" : "This"} tournament can have at most ${max} players`;
  return null;
}

const compareNames = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base", numeric: true });

/** Names from A to Z, ignoring case, so one is easy to find and the list doesn't look like a draw (D29). */
export function alphabetical(names: readonly string[]): string[] {
  return names.toSorted(compareNames);
}

/** The same order, for people with a name. */
export const byName = (a: { name: string }, b: { name: string }) => compareNames(a.name, b.name);

export interface AddedNames {
  /** The list with every name that could be added. */
  names: string[];
  /** Each name that couldn't, with the reason. */
  refused: { name: string; problem: string }[];
}

/**
 * Adds what was typed or pasted: one name, or several on separate lines (D4: a list pasted from a message or a
 * spreadsheet). Blank lines are skipped. Each name is checked against the list as it grows, so a pasted duplicate is
 * refused too.
 */
export function addNames(names: readonly string[], input: string, max = MAX_PLAYERS, registered?: readonly string[]): AddedNames {
  const added = [...names];
  const refused: AddedNames["refused"] = [];
  for (const line of input.split(/\r?\n|\t/)) {
    const name = line.trim();
    if (name === "") continue;
    const problem = nameProblem(name, added, max, registered);
    if (problem === null) added.push(name);
    else refused.push({ name, problem });
  }
  return { names: added, refused };
}
