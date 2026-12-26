import { z } from "@/lib/zod";

/*
 * Leagues as league-service sends them (spec: leagues), read with schemas that list exactly the fields the screens use:
 * a field the server stops sending fails here, not as undefined on screen. league.contract.test.ts reads league-service's
 * real responses with these.
 */

export const MAX_DIVISIONS = 5;
export const MIN_TEAMS = 2;
export const MAX_TEAMS = 15;
export const MAX_SEASONS = 50;
export const LEAGUE_NAME_MAX_LENGTH = 40;
export const DESCRIPTION_MAX_LENGTH = 300;
export const TEAM_NAME_MAX_LENGTH = 30;
export const SEASON_NAME_MAX_LENGTH = 30;
export const ADDRESS_MAX_LENGTH = 30;
export const MAX_BEST_OF = 31;
export const MAX_WIN_POINTS = 10;

const RulesSchema = z.object({
  bestOf: z.number(),
  win: z.number(),
  /** Null when best of is odd, as no match can be drawn. */
  draw: z.number().nullable(),
});

/** The match format and points (D7, D8). */
export type Rules = z.infer<typeof RulesSchema>;

const StatusSchema = z.enum(["draft", "live", "complete"]);

export type SeasonStatus = z.infer<typeof StatusSchema>;

const LeagueSchema = z.object({
  leagueId: z.string().min(1),
  name: z.string(),
  address: z.string(),
  seasons: z.array(z.object({ seasonId: z.string(), name: z.string(), status: StatusSchema, divisionCount: z.number() })),
  /** Null for anyone who doesn't run the league. */
  manage: z
    .object({
      version: z.number(),
      /** What the next season starts from: the last one's divisions and rules, or the league's own (D9). */
      setup: z.object({ divisions: z.array(z.array(z.string())), rules: RulesSchema }),
    })
    .nullable(),
});

export type League = z.infer<typeof LeagueSchema>;

const TeamSchema = z.object({ teamId: z.string(), name: z.string() });

export type Team = z.infer<typeof TeamSchema>;

const FixtureSchema = z.object({
  /** Made here, unique in its division (lib/fixtures.ts). */
  fixtureId: z.string(),
  /** A calendar date, "2027-01-04": the same day wherever it's read. */
  date: z.string(),
  homeId: z.string(),
  awayId: z.string(),
});

export type Fixture = z.infer<typeof FixtureSchema>;

/** The list of fixtures, as it's also kept in the browser until it's saved (lib/fixture-edits.ts). */
export const FixturesSchema = z.array(FixtureSchema);

const DivisionSchema = z.object({
  season: z.object({ seasonId: z.string(), name: z.string(), startDate: z.string(), status: StatusSchema }),
  /** 1 is the top. */
  division: z.number(),
  teams: z.array(TeamSchema),
  /** Soonest first. */
  fixtures: FixturesSchema,
  version: z.number(),
});

/** One division of a season. */
export type Division = z.infer<typeof DivisionSchema>;

/** A league: GET /leagues/{id}, and what creating one or changing its seasons returns. Throws if it isn't one. */
export function readLeague(json: unknown): League {
  return LeagueSchema.parse(json);
}

/** A season's division, and what saving its fixtures returns. Throws if it isn't one. */
export function readDivision(json: unknown): Division {
  return DivisionSchema.parse(json);
}

/** GET /league-addresses/{address}. Throws if it isn't an answer. */
export function readIsFree(json: unknown): boolean {
  return z.object({ isFree: z.boolean() }).parse(json).isFree;
}

/** Where a league's next season is made. */
export function newSeasonPath(leagueId: string): string {
  return `/leagues/season/new?${new URLSearchParams({ id: leagueId })}`;
}

/** Where a season's fixtures are edited. */
export function fixturesPath(leagueId: string, seasonId: string): string {
  return `/leagues/season/fixtures?${new URLSearchParams({ id: leagueId, season: seasonId })}`;
}
