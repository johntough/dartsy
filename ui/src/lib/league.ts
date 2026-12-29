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
export const FREE_WEEK_TITLE_MAX_LENGTH = 40;
export const FREE_WEEK_DESCRIPTION_MAX_LENGTH = 200;
export const MAX_BEST_OF = 31;
export const MAX_WIN_POINTS = 10;
/** The most addresses a league can have had besides its own: each keeps working (D40). */
export const MAX_OLD_ADDRESSES = 5;
/** The creator included, and unused invitations too (D42). */
export const MAX_ADMINISTRATORS = 10;
export const MAX_INVITATIONS = 5;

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

const SeasonSchema = z.object({
  seasonId: z.string(),
  name: z.string(),
  startDate: z.string(),
  status: StatusSchema,
  divisionCount: z.number(),
  /** What they're called (lib/division-names.ts): none until one is named (D52). */
  divisionNames: z.array(z.string()).optional(),
});

/** A season, as its league lists it. */
export type Season = z.infer<typeof SeasonSchema>;

/** What anyone is shown of a league, signed in or not (D38). */
const publicFields = {
  leagueId: z.string().min(1),
  name: z.string(),
  description: z.string(),
  address: z.string(),
  /** In the order they were made. A draft is there for administrators only. */
  seasons: z.array(SeasonSchema),
  /** The one to show first: null when there's none yet, which only its administrators ever see. */
  currentSeasonId: z.string().nullable(),
};

const AdministratorSchema = z.object({ adminId: z.string(), name: z.string(), isCreator: z.boolean(), isYou: z.boolean() });

export type Administrator = z.infer<typeof AdministratorSchema>;

const InvitationSchema = z.object({ invitationId: z.string(), createdAt: z.string(), expiresAt: z.string() });

/** An unused invitation. Its code was only ever shown when it was made. */
export type Invitation = z.infer<typeof InvitationSchema>;

const LeagueSchema = z.object({
  ...publicFields,
  isPublic: z.boolean(),
  role: z.enum(["creator", "administrator", "viewer"]),
  /** Null for anyone who doesn't run the league. */
  manage: z
    .object({
      version: z.number(),
      /** Those it had before, which still work. */
      oldAddresses: z.array(z.string()),
      administrators: z.array(AdministratorSchema),
      /** Null for anyone but the creator. */
      invitations: z.array(InvitationSchema).nullable(),
      /** What the next season starts from: the last one's divisions and rules, or the league's own (D9). */
      setup: z.object({ divisions: z.array(z.array(z.string())), divisionNames: z.array(z.string()).optional(), rules: z.array(RulesSchema) }),
      /** How many seasons can be created without another code (creation-codes, D22). */
      seasonsAllowed: z.number(),
    })
    .nullable(),
});

export type League = z.infer<typeof LeagueSchema>;

const TeamSchema = z.object({
  teamId: z.string(),
  name: z.string(),
  /** Of one removed part way through the season: whether its results are void, or still count (D50). */
  removal: z.enum(["void", "keep"]).optional(),
});

export type Team = z.infer<typeof TeamSchema>;

export type Removal = NonNullable<Team["removal"]>;

const FixtureSchema = z.object({
  /** Made here, unique in its division (lib/fixtures.ts). */
  fixtureId: z.string(),
  /** A calendar date, "2027-01-04": the same day wherever it's read. */
  date: z.string(),
  homeId: z.string(),
  awayId: z.string(),
  /** It won't be played on its date, and has no other yet (D49). */
  isPostponed: z.literal(true).optional(),
  /** A neutral venue's name (D51): none for the home team's. */
  venue: z.string().optional(),
});

export type Fixture = z.infer<typeof FixtureSchema>;

/** The list of fixtures, as it's also kept in the browser until it's saved (lib/fixture-edits.ts). */
export const FixturesSchema = z.array(FixtureSchema);

const freeWeekFields = { freeWeekId: z.string(), date: z.string() };

const FreeWeekSchema = z.discriminatedUnion("kind", [
  z.object({ ...freeWeekFields, kind: z.literal("break"), title: z.string(), description: z.string() }),
  z.object({ ...freeWeekFields, kind: z.literal("team"), teamId: z.string() }),
]);

/** A date with no match (D47): a break for the whole division, such as Christmas, or one team's week off. */
export type FreeWeek = z.infer<typeof FreeWeekSchema>;

export const FreeWeeksSchema = z.array(FreeWeekSchema);

/** All that's edited of a division together. */
export interface Schedule {
  fixtures: readonly Fixture[];
  freeWeeks: readonly FreeWeek[];
}

const DivisionSchema = z.object({
  season: z.object({ seasonId: z.string(), name: z.string(), startDate: z.string(), status: StatusSchema }),
  /** 1 is the top. */
  division: z.number(),
  teams: z.array(TeamSchema),
  /** Soonest first. */
  fixtures: FixturesSchema,
  /** Soonest first. */
  freeWeeks: FreeWeeksSchema,
  version: z.number(),
});

/** One division of a season, as its fixtures are edited. */
export type Division = z.infer<typeof DivisionSchema>;

const placeFields = { position: z.number(), isShared: z.boolean() };
const playerFields = { teamId: z.string(), player: z.string() };

const OneEightiesSchema = z.object({ ...playerFields, count: z.number() });
const CheckoutSchema = z.object({ ...playerFields, score: z.number() });
const BestLegSchema = z.object({ ...playerFields, darts: z.number() });

const matchResultFields = {
  score: z.object({ home: z.number(), away: z.number() }),
  oneEighties: z.array(OneEightiesSchema),
  checkouts: z.array(CheckoutSchema),
  bestLegs: z.array(BestLegSchema),
};

/** What's entered for one match (D27). */
export type MatchResult = z.infer<z.ZodObject<typeof matchResultFields>>;

const PublicResultSchema = z.object({ fixtureId: z.string(), ...matchResultFields });

const StandingSchema = z.object({
  ...placeFields,
  teamId: z.string(),
  played: z.number(),
  won: z.number(),
  drawn: z.number(),
  lost: z.number(),
  gamesFor: z.number(),
  gamesAgainst: z.number(),
  gamesDifference: z.number(),
  points: z.number(),
});

/** A team's row in the table. */
export type Standing = z.infer<typeof StandingSchema>;

/** With its division, as another's can have the same: "2/t3". */
const SideSchema = TeamSchema.extend({ division: z.number() });

const PublicPlayOffSchema = z.object({
  playOffId: z.string(),
  title: z.string(),
  date: z.string(),
  bestOf: z.number(),
  home: SideSchema,
  away: SideSchema,
  /** A neutral venue's name, or null at the home team's (D51). */
  venue: z.string().nullable(),
  /** Null until it's played. */
  result: z.object(matchResultFields).nullable(),
});

/** What to send to change something, and who last did: null for anyone who doesn't run the league (D23). */
const ChangeSchema = z.object({ changeId: z.string(), changedBy: z.string(), changedAt: z.string() }).nullable();

const PlayOffSchema = PublicPlayOffSchema.extend({ manage: ChangeSchema });

/** An extra match once a season has finished, between any two of its teams (D48). */
export type PlayOff = z.infer<typeof PlayOffSchema>;

const PublicDivisionSchema = DivisionSchema.omit({ version: true }).extend({
  /** Its own: another division's can be different (D53). */
  rules: RulesSchema,
  results: z.array(PublicResultSchema),
  /** Those with a team from this division, soonest first. */
  playOffs: z.array(PublicPlayOffSchema),
  /** Best first. */
  standings: z.array(StandingSchema),
  /** Each best first. */
  stats: z.object({
    most180s: z.array(OneEightiesSchema.extend(placeFields)),
    highestCheckouts: z.array(CheckoutSchema.extend(placeFields)),
    bestLegs: z.array(BestLegSchema.extend(placeFields)),
  }),
});

const PlayedDivisionSchema = PublicDivisionSchema.extend({
  results: z.array(PublicResultSchema.extend({ manage: ChangeSchema })),
  playOffs: z.array(PlayOffSchema),
  version: z.number(),
});

/** One division of a season with its results, table and stats, as the league's page shows it. */
export type PlayedDivision = z.infer<typeof PlayedDivisionSchema>;

export type PlayedResult = PlayedDivision["results"][number];

const LeagueSummarySchema = z.object({
  leagueId: z.string(),
  address: z.string(),
  name: z.string(),
  /** Null only in the caller's own list, for a league with none yet. */
  season: z.object({ name: z.string(), status: StatusSchema }).nullable(),
  divisionCount: z.number(),
  teamCount: z.number(),
});

/** A league in a list (D4). */
export type LeagueSummary = z.infer<typeof LeagueSummarySchema>;

const InvitedToSchema = z.object({ name: z.string(), address: z.string(), isAdministrator: z.boolean() });

/** The league an invitation is to, and whether the caller runs it already. */
export type InvitedTo = z.infer<typeof InvitedToSchema>;

/** A league: GET /leagues/{id}, and what creating one or changing its seasons returns. Throws if it isn't one. */
export function readLeague(json: unknown): League {
  return LeagueSchema.parse(json);
}

/** A season's division, and what saving its fixtures returns. Throws if it isn't one. */
export function readDivision(json: unknown): Division {
  return DivisionSchema.parse(json);
}

/** GET /public/leagues/{address}: as someone who doesn't run it sees it. Throws if it isn't one. */
export function readPublicLeague(json: unknown): League {
  return { ...z.object(publicFields).parse(json), isPublic: true, role: "viewer", manage: null };
}

/** A season's division, with its results, and what saving a result or renaming a team returns. Throws if it isn't one. */
export function readPlayedDivision(json: unknown): PlayedDivision {
  return PlayedDivisionSchema.parse(json);
}

/** The same without signing in, which says nothing of who entered what. Throws if it isn't one. */
export function readPublicDivision(json: unknown): PlayedDivision {
  const division = PublicDivisionSchema.parse(json);
  const unmanaged = <T extends object>(entries: T[]) => entries.map((entry) => ({ ...entry, manage: null }));
  return { ...division, results: unmanaged(division.results), playOffs: unmanaged(division.playOffs), version: 0 };
}

/** GET /leagues?list=…. Throws if it isn't a list. */
export function readLeagues(json: unknown): LeagueSummary[] {
  return z.object({ leagues: z.array(LeagueSummarySchema) }).parse(json).leagues;
}

/** A new invitation's code, returned this once, and the league with it. Throws if it isn't one. */
export function readNewInvitation(json: unknown): { code: string; league: League } {
  return z.object({ code: z.string(), league: LeagueSchema }).parse(json);
}

/** POST /league-invitations/check. Throws if it isn't an answer. */
export function readInvitedTo(json: unknown): InvitedTo {
  return InvitedToSchema.parse(json);
}

/** GET /league-addresses/{address}. Throws if it isn't an answer. */
export function readIsFree(json: unknown): boolean {
  return z.object({ isFree: z.boolean() }).parse(json).isFree;
}

/** A league's own page, the link that's shared (D31). Its ID works in place of its address. */
export function leaguePath(address: string): string {
  return `/leagues/${encodeURIComponent(address)}`;
}

export function administratorsPath(address: string): string {
  return `${leaguePath(address)}/administrators`;
}

const JOIN_PATH = "/leagues/join";

/** An invitation's link (D42). The code is after the #, which a browser never sends to the site. */
export function invitationPath(code: string): string {
  return `${JOIN_PATH}#${code}`;
}

/** Where a league's next season is made. */
export function newSeasonPath(leagueId: string): string {
  return `/leagues/season/new?${new URLSearchParams({ id: leagueId })}`;
}

/** Where a season's fixtures are edited. */
export function fixturesPath(leagueId: string, seasonId: string): string {
  return `/leagues/season/fixtures?${new URLSearchParams({ id: leagueId, season: seasonId })}`;
}
