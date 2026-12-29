import { divisionName, type DivisionNames, divisionNamesProblem } from "@/lib/division-names";
import {
  ADDRESS_MAX_LENGTH,
  LEAGUE_NAME_MAX_LENGTH,
  MAX_DIVISIONS,
  MAX_TEAMS,
  MIN_TEAMS,
  type Rules,
  SEASON_NAME_MAX_LENGTH,
  TEAM_NAME_MAX_LENGTH,
} from "@/lib/league";
import { PRINTABLE } from "@/lib/tournament-names";
import { normaliseKey } from "@/lib/venues";

/*
 * Setting up a league or a season (spec: leagues, D5-D10, D31): the rules league-service checks, checked as things are
 * typed so that it never refuses what the wizards send. league.contract.test.ts checks they agree.
 */

/** Letters whose accent isn't a separate mark, so that taking marks off leaves them as they are. */
const PLAIN_LETTERS: Record<string, string> = { ß: "ss", ø: "o", æ: "ae", œ: "oe", ł: "l", đ: "d" };

/** The tab's own screens, which an address would hide. */
const RESERVED_ADDRESSES = ["new", "season", "join"];

const ADDRESS_MIN_LENGTH = 3;

/**
 * An address made from a league's name: "Café & Bar Darts" is cafe-and-bar-darts. One that would be too short or is
 * reserved has "-league" added. Empty for a name with none of the letters an address can have: the creator types one.
 */
export function suggestAddress(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/[ßøæœłđ]/g, (letter) => PLAIN_LETTERS[letter]!)
    .normalize("NFKD")
    .replace(/[\p{M}'’]/gu, "")
    .replaceAll("&", " and ")
    .split(/[^a-z0-9]/)
    .filter((word) => word !== "");
  let address = "";
  for (const word of words) {
    const longer = address === "" ? word.slice(0, ADDRESS_MAX_LENGTH) : `${address}-${word}`;
    if (longer.length > ADDRESS_MAX_LENGTH) break;
    address = longer;
  }
  if (address === "") return "";
  return addressProblem(address) === null ? address : `${address}-league`;
}

/** What's typed as an address, as it'll be kept: capitals don't matter, and a space becomes a hyphen. */
export function typedAddress(typed: string): string {
  return typed.trimStart().toLowerCase().replace(/\s/g, "-");
}

/** Why an address can't be used, or null if it can: whether it's free is for the server to say. */
export function addressProblem(address: string): string | null {
  if (address.length < ADDRESS_MIN_LENGTH) return `Use at least ${ADDRESS_MIN_LENGTH} letters or digits`;
  if (address.length > ADDRESS_MAX_LENGTH) return `Use at most ${ADDRESS_MAX_LENGTH} characters`;
  if (!/^[a-z0-9-]+$/.test(address)) return "Use only the letters a to z, digits and hyphens";
  if (/^-|--|-$/.test(address)) return "Use single hyphens, between letters or digits";
  if (RESERVED_ADDRESSES.includes(address)) return `"${address}" is kept for Dartsy's own pages`;
  return null;
}

/** Whether a league can have a name: with a letter or digit, which the lists sort by. */
export function isLeagueName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length <= LEAGUE_NAME_MAX_LENGTH && PRINTABLE.test(trimmed) && normaliseKey(trimmed) !== "";
}

/** A description as it's sent: its lines kept, and anything invisible that was pasted with it (a tab, say) made a space. */
export function cleanDescription(typed: string): string {
  return typed
    .replace(/\r\n?/g, "\n")
    .replace(/[^\P{C}\n]/gu, " ")
    .trim();
}

/** Why a season can't have a name, or null if it can. `others` are the league's seasons'. */
export function seasonNameProblem(name: string, others: readonly string[]): string | null {
  const trimmed = name.trim();
  if (trimmed === "") return "Enter a name";
  if (trimmed.length > SEASON_NAME_MAX_LENGTH) return `Names can be at most ${SEASON_NAME_MAX_LENGTH} characters`;
  if (!PRINTABLE.test(trimmed)) return "Names can't contain special characters";
  if (others.some((other) => sameName(other, trimmed))) return `This league already has a season called ${trimmed}`;
  return null;
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * The divisions being set up. There's a list of teams for each there could be, Division 1 first, of which the first
 * `count` are the league's: so choosing fewer divisions by mistake, then more again, loses no teams.
 */
export interface DivisionSetup {
  count: number;
  divisions: readonly (readonly string[])[];
  /** As typed, empty for one with none (D52). As many as there are divisions there could be. */
  names: readonly string[];
}

export function setupFrom(divisions: readonly (readonly string[])[], names?: DivisionNames): DivisionSetup {
  const each = <T,>(from: (index: number) => T) => Array.from({ length: MAX_DIVISIONS }, (_, index) => from(index));
  return { count: divisions.length, divisions: each((index) => divisions[index] ?? []), names: each((index) => names?.[index] ?? "") };
}

/** The league's own divisions, to send. */
export function chosenDivisions({ count, divisions }: DivisionSetup): string[][] {
  return divisions.slice(0, count).map((teams) => [...teams]);
}

/** The chosen divisions' names, to send: undefined if none has one. A division on its own doesn't need one. */
export function chosenNames({ count, names }: DivisionSetup): string[] | undefined {
  const chosen = names.slice(0, count).map((name) => name.trim());
  return count > 1 && chosen.some((name) => name !== "") ? chosen : undefined;
}

export function nameDivision(setup: DivisionSetup, index: number, name: string): DivisionSetup {
  return { ...setup, names: setup.names.with(index, name) };
}

const withTeams = (setup: DivisionSetup, index: number, teams: readonly string[]): DivisionSetup => ({
  ...setup,
  divisions: setup.divisions.map((existing, other) => (other === index ? teams : existing)),
});

function teamProblem(name: string, setup: DivisionSetup, index: number): string | null {
  if (name.length > TEAM_NAME_MAX_LENGTH) return `${name.slice(0, TEAM_NAME_MAX_LENGTH)}… is over ${TEAM_NAME_MAX_LENGTH} characters`;
  if (!PRINTABLE.test(name)) return "Names can't contain special characters";
  const already = chosenDivisions(setup).findIndex((teams) => teams.some((team) => sameName(team, name)));
  if (already !== -1) return `${name} is already in ${divisionName(setup.names, already + 1)}`;
  if (setup.divisions[index]!.length >= MAX_TEAMS) return `${name} wasn't added: a division can have at most ${MAX_TEAMS} teams`;
  return null;
}

/**
 * Adds what was typed or pasted to a division: one team, or several on separate lines. Each is checked against every
 * team so far, so a pasted duplicate is refused too. `refused` says why, for each that couldn't be added.
 */
export function addTeams(setup: DivisionSetup, index: number, input: string): { setup: DivisionSetup; refused: string[] } {
  let added = setup;
  const refused: string[] = [];
  for (const line of input.split(/[\r\n\t]/)) {
    const name = line.trim();
    if (name === "") continue;
    const problem = teamProblem(name, added, index);
    if (problem !== null) {
      refused.push(problem);
      continue;
    }
    // Perhaps also in a division that isn't the league's any more, which could be chosen again.
    const without = { ...added, divisions: added.divisions.map((teams) => teams.filter((team) => !sameName(team, name))) };
    added = withTeams(without, index, [...without.divisions[index]!, name]);
  }
  return { setup: added, refused };
}

export function removeTeam(setup: DivisionSetup, index: number, name: string): DivisionSetup {
  return withTeams(setup, index, setup.divisions[index]!.filter((team) => team !== name));
}

/** Whether a team can be moved to a division: it's one of the league's, and has room. */
export function canMoveTo({ count, divisions }: DivisionSetup, index: number): boolean {
  return index >= 0 && index < count && divisions[index]!.length < MAX_TEAMS;
}

/** Promotes or relegates a team (D9). */
export function moveTeam(setup: DivisionSetup, from: number, to: number, name: string): DivisionSetup {
  return withTeams(removeTeam(setup, from, name), to, [...setup.divisions[to]!, name]);
}

/** Why a team can't be renamed to something, or null if it can. `others` are the rest of its division's (D12). */
export function renameProblem(name: string, others: readonly string[]): string | null {
  const trimmed = name.trim();
  if (trimmed === "") return "Enter a name";
  if (trimmed.length > TEAM_NAME_MAX_LENGTH) return `Names can be at most ${TEAM_NAME_MAX_LENGTH} characters`;
  if (!PRINTABLE.test(trimmed)) return "Names can't contain special characters";
  return others.some((other) => sameName(other, trimmed)) ? `${trimmed} is already in this division` : null;
}

/** What's still to do before the divisions can be used, or null if they can. */
export function divisionsProblem(setup: DivisionSetup): string | null {
  const names = chosenNames(setup);
  const short = chosenDivisions(setup).findIndex((teams) => teams.length < MIN_TEAMS);
  if (short !== -1) return `${divisionName(names, short + 1)} needs at least ${MIN_TEAMS} teams`;
  return names === undefined ? null : divisionNamesProblem(names);
}

/** The rules being chosen. The points for a draw are kept while best of is odd, for when it's even again. */
export interface RulesSetup {
  bestOf: number;
  win: number;
  draw: number;
}

export const DEFAULT_RULES: RulesSetup = { bestOf: 12, win: 3, draw: 1 };

/** Whether a match can be drawn. */
export const canDraw = (bestOf: number) => bestOf % 2 === 0;

export function rulesFrom({ bestOf, win, draw }: Rules): RulesSetup {
  return { bestOf, win, draw: draw ?? Math.min(DEFAULT_RULES.draw, win) };
}

/** The rules as they're sent: no points for a draw when there can't be one (D8). */
export function toRules({ bestOf, win, draw }: RulesSetup): Rules {
  return { bestOf, win, draw: canDraw(bestOf) ? draw : null };
}

/** With other points for a win: a draw is never worth more. */
export function withWin(rules: RulesSetup, win: number): RulesSetup {
  return { ...rules, win, draw: Math.min(rules.draw, win) };
}

/** Each division's rules, being chosen (D53). As many as there are divisions there could be, as their teams are. */
export interface FormatSetup {
  /** Then they're all as the first's. The others are kept, for if this was a mistake. */
  isSame: boolean;
  each: readonly RulesSetup[];
}

export function formatFrom(rules: readonly Rules[]): FormatSetup {
  const first = rules[0]!;
  return {
    isSame: rules.every(({ bestOf, win, draw }) => bestOf === first.bestOf && win === first.win && draw === first.draw),
    each: Array.from({ length: MAX_DIVISIONS }, (_, index) => rulesFrom(rules[index] ?? first)),
  };
}

export const DEFAULT_FORMAT = formatFrom([toRules(DEFAULT_RULES)]);

/** With other rules for a division, or for all of them while they're the same. */
export function withRules(format: FormatSetup, index: number, rules: RulesSetup): FormatSetup {
  return { ...format, each: format.each.map((existing, other) => (format.isSame || other === index ? rules : existing)) };
}

/** The rules of a league's divisions, to send. */
export function chosenRules({ isSame, each }: FormatSetup, count: number): Rules[] {
  return each.slice(0, count).map((rules) => toRules(isSame ? each[0]! : rules));
}

/** "First to 7. A 6–6 draw is possible." for a best of 12. */
export function formatText(bestOf: number): string {
  const firstTo = `First to ${Math.floor(bestOf / 2) + 1}.`;
  return canDraw(bestOf) ? `${firstTo} A ${bestOf / 2}–${bestOf / 2} draw is possible.` : `${firstTo} No draws.`;
}

const pad = (value: number) => String(value).padStart(2, "0");

/** The first and last dates a season can start (D10): this day last year, and next year, where the browser is. */
export function startLimits(now: Date): { min: string; max: string } {
  const inYear = (year: number) => {
    const date = new Date(year, now.getMonth(), now.getDate());
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  };
  return { min: inYear(now.getFullYear() - 1), max: inYear(now.getFullYear() + 1) };
}

/** Why a season can't start on a date, or null if it can or there's none yet. */
export function startProblem(date: string, now: Date): string | null {
  if (date === "") return null;
  const { min, max } = startLimits(now);
  // A year of more than four digits sorts too early.
  return date < min || date > max || date.length > max.length ? "Choose a date within a year of today" : null;
}
