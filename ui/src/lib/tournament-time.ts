import type { TournamentSummary } from "@/lib/tournament";

/*
 * When a tournament starts (spec: tournament-board-scoring, D27, D29, D32). Its start is sent and stored as an instant
 * in UTC; the date and time are typed, and shown, in the browser's own time zone.
 */

const START = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** A tournament's date and time, as "Fri, 18 Dec, 2026, 19:30": the date as the match history has it. */
export function formatStart(startsAt: string): string {
  const part = Object.fromEntries(START.formatToParts(new Date(startsAt)).map((p) => [p.type, p.value]));
  return `${part.weekday}, ${part.day} ${part.month}, ${part.year}, ${part.hour}:${part.minute}`;
}

/** A date and a time as the browser's date and time inputs hold them: "2026-12-18" and "19:30". Empty until chosen. */
export interface StartInputs {
  date: string;
  time: string;
}

const pad = (value: number) => String(value).padStart(2, "0");
const dateInput = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** An instant as the inputs would hold it, to edit it. */
export function toInputs(startsAt: string): StartInputs {
  const start = new Date(startsAt);
  return { date: dateInput(start), time: `${pad(start.getHours())}:${pad(start.getMinutes())}` };
}

/** The first and last dates offered: today, and this day next year. tournament-service allows a little more each way. */
export function dateLimits(now: Date): { min: string; max: string } {
  return { min: dateInput(now), max: dateInput(new Date(now.getFullYear() + 1, now.getMonth(), now.getDate())) };
}

/** The instant the inputs name in the browser's time zone, or null until both are filled in with a real date and time. */
export function toStartsAt({ date, time }: StartInputs): string | null {
  // Not a valid time with either part empty.
  const start = new Date(`${date}T${time}`);
  return Number.isNaN(start.getTime()) ? null : start.toISOString();
}

/** Why a date can't be chosen, or null if it can or there's none yet. A typed date isn't held to the input's limits. */
export function dateProblem(date: string, now: Date): string | null {
  if (date === "") return null;
  const { min, max } = dateLimits(now);
  if (date < min) return "Choose today or a later date";
  // A year of more than four digits is later, but sorts earlier.
  if (date > max || date.length > max.length) return "Choose a date within the next year";
  return null;
}

/** The list's tabs, and what a tournament is called everywhere else. */
export type Phase = "live" | "upcoming" | "results";

/**
 * Which tab a tournament is in at `now`, as tournament-service decides it: finished, live from its start once it's
 * drawn, and otherwise upcoming, even if it's drawn.
 */
export function phaseOf({ status, startsAt }: Pick<TournamentSummary, "status" | "startsAt">, now: Date): Phase {
  if (status === "complete") return "results";
  return status === "inProgress" && Date.parse(startsAt) <= now.getTime() ? "live" : "upcoming";
}
