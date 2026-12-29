import { activeTeams, dateProblem } from "@/lib/fixtures";
import { divisionName, type DivisionNames } from "@/lib/division-names";
import { type Division, MAX_BEST_OF, type PlayedDivision, type PlayOff } from "@/lib/league";
import type { SavePlayOffRequest } from "@/lib/league-requests";
import type { ResultDivision } from "@/lib/league-results";
import { canDraw } from "@/lib/league-setup";
import { PRINTABLE } from "@/lib/tournament-names";
import { isVenue } from "@/lib/venues";

/*
 * Play-offs (spec: leagues, D48): extra matches once a season has finished, between any two of its teams. A team's ID is
 * only unique in its division, so theirs have both: "2/t3".
 */

export const PLAY_OFF_TITLE_MAX_LENGTH = 40;

/** A play-off being made or changed: its teams are empty, and its venue undefined, until they're chosen. */
export type PlayOffInputs = Omit<SavePlayOffRequest, "result" | "expectedChangeId">;

/** Odd, so that somebody wins. */
export const PLAY_OFF_FORMATS = Array.from({ length: MAX_BEST_OF }, (_, index) => index + 1).filter((bestOf) => !canDraw(bestOf));

/** A new one, today, with the season's format, or one more game if that could be drawn. */
export function newPlayOff(bestOf: number, today: string): PlayOffInputs {
  return { title: "Play-off", date: today, bestOf: canDraw(bestOf) ? bestOf + 1 : bestOf, homeId: "", awayId: "", venue: undefined };
}

export function playOffInputs({ title, date, bestOf, home, away, venue }: PlayOff): PlayOffInputs {
  return { title, date, bestOf, homeId: home.teamId, awayId: away.teamId, venue };
}

/** Whether it can be saved yet. Where it's played has to be chosen, as it's often somewhere neutral (D51). */
export function isPlayOff({ title, date, homeId, awayId, venue }: PlayOffInputs, startDate: string): boolean {
  const trimmed = title.trim();
  const hasTitle = trimmed.length <= PLAY_OFF_TITLE_MAX_LENGTH && PRINTABLE.test(trimmed);
  const hasVenue = venue !== undefined && isVenue(venue);
  return hasTitle && hasVenue && dateProblem(date, startDate) === null && homeId !== "" && awayId !== "" && homeId !== awayId;
}

/** Each division's teams, as a play-off knows them: not one that was removed (D50). */
export function sidesIn({ division, teams }: Pick<Division, "division" | "teams">): { teamId: string; name: string }[] {
  return activeTeams(teams).map(({ teamId, name }) => ({ teamId: `${division}/${teamId}`, name }));
}

/** Those still to be played, soonest first, and those that have been, latest first. */
export function splitPlayOffs({ playOffs }: PlayedDivision): { unplayed: PlayOff[]; played: PlayOff[] } {
  return { unplayed: playOffs.filter(({ result }) => result === null), played: playOffs.filter(({ result }) => result !== null).reverse() };
}

/** "Best of 13", with the divisions if they're two: "Best of 13 · Division 1 v Division 2". */
export function playOffText({ bestOf, home, away }: PlayOff, names: DivisionNames): string {
  const format = `Best of ${bestOf}`;
  return home.division === away.division ? format : `${format} · ${divisionName(names, home.division)} v ${divisionName(names, away.division)}`;
}

/** Whether a play-off has decided the order of any of a division's teams: those it was between are level on points. */
export function isDecidedByPlayOff({ division, standings, playOffs }: PlayedDivision): boolean {
  const points = new Map(standings.map((row) => [`${division}/${row.teamId}`, row.points]));
  return playOffs.some(({ home, away, result }) => result !== null && points.has(home.teamId) && points.get(home.teamId) === points.get(away.teamId));
}

/**
 * What entering its result needs in place of a division's: its two teams, its format, any result it has, and the names
 * entered for either this season, from the division showing.
 */
export function resultDivision(division: PlayedDivision, { playOffId, bestOf, home, away, result, manage }: PlayOff): ResultDivision {
  const here = <T extends { teamId: string }>(entries: T[]) => entries.map((entry) => ({ ...entry, teamId: `${division.division}/${entry.teamId}` }));
  const others = division.results.map((other) => ({
    ...other,
    oneEighties: here(other.oneEighties),
    checkouts: here(other.checkouts),
    bestLegs: here(other.bestLegs),
  }));
  return {
    season: { rules: { bestOf } },
    teams: [home, away],
    results: result === null ? others : [...others, { ...result, fixtureId: playOffId, manage }],
  };
}
