import { PRINTABLE, normaliseKey } from '@dartsy/shared/names';
import { type StandingsRow, standings } from '@dartsy/shared/standings';
import { z } from 'zod';
import type { Fixture, FreeWeek } from './fixture-rules';
import { decidersOf, involving, sideId } from './play-off-rules';
import { type Removal, isVoid, ranked } from './removal-rules';
import { type MatchResult, isCheckout } from './result-rules';
import { type DivisionStats, divisionStats } from './stats';

/*
 * Leagues, their seasons and divisions (spec: leagues): what's asked for, what's stored, and what each caller is shown.
 * league-service.ts has the rules for changing them.
 */

export const MAX_DIVISIONS = 5;
export const MAX_TEAMS = 15;
/** An address changed more often than this would leave the league's item growing for ever (D40). */
export const MAX_OLD_ADDRESSES = 5;
export const MAX_SEASONS = 50;
/** The creator included (D42). */
export const MAX_ADMINISTRATORS = 10;
export const MAX_INVITATIONS = 5;

/** The tab's own screens, which an address would hide (D31). */
const RESERVED_ADDRESSES = ['new', 'season', 'join'];

/** A league's address: 3-30 of a-z, 0-9 and single hyphens inside. Capitals don't matter (D31). */
export const AddressSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(30)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .refine((address) => !RESERVED_ADDRESSES.includes(address), { message: 'That address is reserved' });

/** With a letter or digit, which the lists sort by. */
const LeagueNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(PRINTABLE)
  .refine((name) => normaliseKey(name) !== '', { message: 'A league needs a letter or a digit' });

/** Lines of text. */
const TextSchema = z
  .string()
  .trim()
  .refine((text) => text.split('\n').every((line) => line === '' || PRINTABLE.test(line)), { message: 'Unprintable characters' });

const DescriptionSchema = TextSchema.max(300);

const TeamNameSchema = z.string().trim().min(1).max(30).regex(PRINTABLE);

/** How two names are compared: ignoring case. */
export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const allDifferent = (names: string[]) => new Set(names.map((name) => name.toLowerCase())).size === names.length;

/** Each division's teams, Division 1 first. No name twice in the league (D6). */
const DivisionsSchema = z
  .array(z.array(TeamNameSchema).min(2).max(MAX_TEAMS))
  .min(1)
  .max(MAX_DIVISIONS)
  .refine((divisions) => allDifferent(divisions.flat()), { message: 'Team names must all be different' });

/** Each division's name (D52), empty for one known by its number. No two can look the same. */
const DivisionNamesSchema = z
  .array(z.string().trim().max(20).refine((name) => name === '' || PRINTABLE.test(name), { message: 'Unprintable characters' }))
  .refine((names) => allDifferent(names.map((name, index) => name || `Division ${index + 1}`)), { message: 'Division names must all be different' });

type Setup = { divisions: unknown[]; divisionNames?: string[] | undefined; rules: unknown[] };

/** One for each division, if there are any. */
const isNamedThroughout = ({ divisions, divisionNames }: Setup) => divisionNames === undefined || divisionNames.length === divisions.length;
const NAMES_MISMATCH = { message: 'There must be a name for each division' };

/** Each division has its own, though they're often all the same (D53). */
const hasRulesThroughout = ({ divisions, rules }: Setup) => rules.length === divisions.length;
const RULES_MISMATCH = { message: 'There must be rules for each division' };

/** The match format and points (D7, D8). `draw` is null when best of is odd, as no match can be drawn. */
export const RulesSchema = z
  .strictObject({
    bestOf: z.number().int().min(1).max(31),
    win: z.number().int().min(1).max(10),
    draw: z.number().int().min(0).nullable(),
  })
  .refine(({ bestOf, draw }) => (bestOf % 2 === 0) === (draw !== null), { message: 'Points for a draw go with an even best of' })
  .refine(({ win, draw }) => (draw ?? 0) <= win, { message: "A draw can't be worth more than a win" });

export type Rules = z.infer<typeof RulesSchema>;

const DateSchema = z.iso.date();
const VersionSchema = z.number().int().min(1);

/** More than any code: what can't be one is refused by creation-codes.ts, as an unknown one is. */
const CodeSchema = z.string().max(50);

/** POST /league-codes/check. */
export const CheckCodeRequestSchema = z.object({ code: CodeSchema });

export type CheckCodeRequest = z.infer<typeof CheckCodeRequestSchema>;

/** POST /leagues. The creator is always the caller, never the body. */
export const CreateLeagueRequestSchema = z.object({
  /** Made by the browser, so a resent create makes one league (D5). */
  leagueId: z.uuid(),
  name: LeagueNameSchema,
  description: DescriptionSchema,
  address: AddressSchema,
  isPublic: z.boolean(),
  divisions: DivisionsSchema,
  /** Each division's, Division 1 first. */
  rules: z.array(RulesSchema),
  divisionNames: DivisionNamesSchema.optional(),
  /** Lets the caller create it, and its first season (spec: creation-codes, D20). Used up by it. */
  code: CodeSchema,
}).refine(isNamedThroughout, NAMES_MISMATCH).refine(hasRulesThroughout, RULES_MISMATCH);

export type CreateLeagueRequest = z.infer<typeof CreateLeagueRequestSchema>;

/** PUT /leagues/{leagueId}. */
export const EditLeagueRequestSchema = z.object({
  name: LeagueNameSchema,
  description: DescriptionSchema,
  address: AddressSchema,
  isPublic: z.boolean(),
  expectedVersion: VersionSchema,
});

export type EditLeagueRequest = z.infer<typeof EditLeagueRequestSchema>;

const SeasonNameSchema = z.string().trim().min(1).max(30).regex(PRINTABLE);

/** POST /leagues/{leagueId}/seasons. The version, here and for every change to a season, is the league's. */
export const CreateSeasonRequestSchema = z.object({
  /** Made by the browser, as a league's is. */
  seasonId: z.uuid(),
  name: SeasonNameSchema,
  startDate: DateSchema,
  divisions: DivisionsSchema,
  /** Each division's, Division 1 first. */
  rules: z.array(RulesSchema),
  expectedVersion: VersionSchema,
  divisionNames: DivisionNamesSchema.optional(),
  /** Needed only if the league has no season left to create, and used up only then (creation-codes, D21, D22). */
  code: CodeSchema.optional(),
}).refine(isNamedThroughout, NAMES_MISMATCH).refine(hasRulesThroughout, RULES_MISMATCH);

export type CreateSeasonRequest = z.infer<typeof CreateSeasonRequestSchema>;

/** PUT /leagues/{leagueId}/seasons/{seasonId}. */
export const EditSeasonRequestSchema = z.object({
  name: SeasonNameSchema,
  startDate: DateSchema,
  /** Left as they are if there are none, as from a page opened before there were any. */
  divisionNames: DivisionNamesSchema.optional(),
  expectedVersion: VersionSchema,
});

export type EditSeasonRequest = z.infer<typeof EditSeasonRequestSchema>;

const StatusSchema = z.enum(['draft', 'live', 'complete']);

export type SeasonStatus = z.infer<typeof StatusSchema>;

/** PUT /leagues/{leagueId}/seasons/{seasonId}/status. */
export const SeasonStatusRequestSchema = z.object({ status: StatusSchema, expectedVersion: VersionSchema });

export type SeasonStatusRequest = z.infer<typeof SeasonStatusRequestSchema>;

/** A neutral venue's name (D51), as long as a tournament's can be. */
const VenueSchema = z.string().trim().min(1).max(40).regex(PRINTABLE);

/** The ID is short, as a division keeps up to 420 in one item. */
const FixtureSchema = z.object({
  fixtureId: z.string().regex(/^[\w-]{8}$/),
  date: DateSchema,
  homeId: z.string(),
  awayId: z.string(),
  isPostponed: z.literal(true).optional(),
  venue: VenueSchema.optional(),
}) satisfies z.ZodType<Fixture>;

const freeWeekFields = { freeWeekId: z.string().regex(/^[\w-]{8}$/), date: DateSchema };

/** A break for the whole division, or one team's free week (D47). */
const FreeWeekSchema = z.discriminatedUnion('kind', [
  z.object({ ...freeWeekFields, kind: z.literal('break'), title: z.string().trim().min(1).max(40).regex(PRINTABLE), description: TextSchema.max(200) }),
  z.object({ ...freeWeekFields, kind: z.literal('team'), teamId: z.string() }),
]) satisfies z.ZodType<FreeWeek>;

/** PUT .../divisions/{division}/fixtures: all of them, in place of what's there. The version is the division's. */
export const SaveFixturesRequestSchema = z.object({
  fixtures: z.array(FixtureSchema),
  /** Left as they are if there's none, as from a page opened before there were any. */
  freeWeeks: z.array(FreeWeekSchema).optional(),
  expectedVersion: VersionSchema,
});

export type SaveFixturesRequest = z.infer<typeof SaveFixturesRequestSchema>;

/** PUT .../divisions/{division}/teams/{teamId}. The version is the division's. */
export const RenameTeamRequestSchema = z.object({ name: TeamNameSchema, expectedVersion: VersionSchema });

export type RenameTeamRequest = z.infer<typeof RenameTeamRequestSchema>;

const RemovalSchema = z.enum(['void', 'keep']) satisfies z.ZodType<Removal>;

/** PUT .../divisions/{division}/teams/{teamId}/removal: removes a team, or, with null, puts it back (D50). The version is the division's. */
export const RemoveTeamRequestSchema = z.object({ removal: RemovalSchema.nullable(), expectedVersion: VersionSchema });

export type RemoveTeamRequest = z.infer<typeof RemoveTeamRequestSchema>;

const ScoreSchema = z.object({ home: z.number().int().min(0), away: z.number().int().min(0) });

/** Who it was: a name as typed (D29), in one of the two teams. */
const playerFields = { teamId: z.string(), player: z.string().trim().min(1).max(24).regex(PRINTABLE) };

/** One match's result (D27, D28). result-rules.ts has what depends on the fixture and the format. */
const MatchResultSchema = z.object({
  score: ScoreSchema,
  oneEighties: z.array(z.object({ ...playerFields, count: z.number().int().min(1).max(50) })),
  checkouts: z.array(
    z.object({ ...playerFields, score: z.number().int().refine(isCheckout, { message: 'Not a possible checkout' }) }),
  ),
  bestLegs: z.array(z.object({ ...playerFields, darts: z.number().int().min(6).max(99) })),
}) satisfies z.ZodType<MatchResult>;

/**
 * PUT .../fixtures/{fixtureId}/result: enters, edits or, with a null result, clears one (D23). `expectedChangeId` is that
 * of the result the caller saw, or null if there was none.
 */
export const SaveResultRequestSchema = z
  .object({ result: MatchResultSchema.nullable(), expectedChangeId: z.string().nullable() })
  .refine(({ result, expectedChangeId }) => result !== null || expectedChangeId !== null, { message: 'There is nothing to clear' });

export type SaveResultRequest = z.infer<typeof SaveResultRequestSchema>;

const SideSchema = z.string().regex(/^\d\/\w+$/);

const playOffFields = {
  title: z.string().trim().min(1).max(40).regex(PRINTABLE),
  date: DateSchema,
  /** Odd, so that somebody wins. */
  bestOf: z.number().int().min(1).max(31).refine((bestOf) => bestOf % 2 === 1, { message: "A play-off can't be drawn" }),
  homeId: SideSchema,
  awayId: SideSchema,
  /** Null at the home team's, as is one from before there was a choice. */
  venue: VenueSchema.nullable().default(null),
  result: MatchResultSchema.nullable(),
};

/**
 * PUT .../play-offs/{playOffId}: makes or changes a play-off, with its result once there is one (D48). `expectedChangeId`
 * is that of the one the caller saw, or null for a new one.
 */
export const SavePlayOffRequestSchema = z.object({ ...playOffFields, expectedChangeId: z.string().nullable() });

export type SavePlayOffRequest = z.infer<typeof SavePlayOffRequestSchema>;

/** Made by the browser, as a fixture's is. */
export const PlayOffIdSchema = z.string().regex(/^[\w-]{8}$/);

/** POST /league-invitations/check and /accept. In the body, so that it's in no access log. */
export const InvitationRequestSchema = z.object({ code: z.string() });

// What's stored, checked when it's read: a corrupt item fails loudly.

const AdministratorSchema = z.object({
  /** What the API calls them by: their account's subject is never returned (D35). */
  adminId: z.string(),
  subject: z.string(),
  name: z.string(),
  isCreator: z.boolean(),
});

export type Administrator = z.infer<typeof AdministratorSchema>;

/** An unused invitation to run a league (D42). Its code is stored nowhere: only the hash that finds it. */
const InvitationSchema = z.object({
  invitationId: z.string(),
  codeHash: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
});

export type Invitation = z.infer<typeof InvitationSchema>;

/** A season as the league's item lists it, so that a league's page and the lists need read no season. */
const LeagueSeasonSchema = z.object({
  seasonId: z.string(),
  name: z.string(),
  startDate: z.string(),
  status: StatusSchema,
  divisionCount: z.number().int(),
  /** Kept here only, as every screen reads the league (D52). None until one is named. */
  divisionNames: z.array(z.string()).optional(),
  teamCount: z.number().int(),
});

export type LeagueSeason = z.infer<typeof LeagueSeasonSchema>;

export const StoredLeagueSchema = z.object({
  leagueId: z.string(),
  name: z.string(),
  description: z.string(),
  /** The current one first, then those it had before, which still work (D40). */
  addresses: z.array(z.string()),
  isPublic: z.boolean(),
  administrators: z.array(AdministratorSchema),
  /**
   * Taken off when used or cancelled, so being here is what makes one usable. An expired one may stay until the next is
   * made. Leagues made before there were any have none.
   */
  invitations: z.array(InvitationSchema).default([]),
  /** What the next season starts from: the last season's divisions and rules, or the league's own for the first (D9). */
  setup: z.object({ divisions: z.array(z.array(z.string())), divisionNames: z.array(z.string()).optional(), rules: z.array(RulesSchema) }),
  /** In the order they were made. */
  seasons: z.array(LeagueSeasonSchema),
  /**
   * How many more can be created without another code (spec: creation-codes, D22): 1 for a new league, and back to 1 when
   * a draft is deleted. Leagues made before there were codes have none.
   */
  seasonsAllowed: z.number().int().default(0),
  createdAt: z.string(),
  version: z.number().int(),
});

export type StoredLeague = z.infer<typeof StoredLeagueSchema>;

export const StoredSeasonSchema = z.object({
  leagueId: z.string(),
  seasonId: z.string(),
  name: z.string(),
  startDate: z.string(),
  status: StatusSchema,
  /** How many fixtures each division has, so that going live needn't read them (D12). */
  fixtureCounts: z.array(z.number().int()),
  resultCount: z.number().int(),
  /** Changed by every save of the season, its fixtures or a result, so none can be missed by a change of status. */
  version: z.number().int(),
});

export type StoredSeason = z.infer<typeof StoredSeasonSchema>;

/** `removal` is of one removed part way through the season, and says what became of its results (D50). */
const TeamSchema = z.object({ teamId: z.string(), name: z.string(), removal: RemovalSchema.optional() });

export type Team = z.infer<typeof TeamSchema>;

export const StoredDivisionSchema = z.object({
  leagueId: z.string(),
  seasonId: z.string(),
  /** 1 is the top. */
  division: z.number().int(),
  /** Fixed when the season is created. Divisions can have different ones (D53). */
  rules: RulesSchema,
  teams: z.array(TeamSchema),
  fixtures: z.array(FixtureSchema),
  /** Divisions made before there were any have none. */
  freeWeeks: z.array(FreeWeekSchema).default([]),
  version: z.number().int(),
});

export type StoredDivision = z.infer<typeof StoredDivisionSchema>;

export const StoredResultSchema = MatchResultSchema.extend({
  leagueId: z.string(),
  seasonId: z.string(),
  division: z.number().int(),
  fixtureId: z.string(),
  /**
   * New each time it's saved. A version number would start again after a result is cleared, so an edit of the old one could
   * replace whatever was entered since.
   */
  changeId: z.string(),
  /** The administrator's name, kept here as they may have left. Replaced if they delete their account (forgetAdministrator). */
  changedBy: z.string(),
  changedAt: z.string(),
});

export type StoredResult = z.infer<typeof StoredResultSchema>;

/** An extra match once the season has finished (D48). It's the season's, as its teams can be from two divisions. */
export const StoredPlayOffSchema = z.object({
  ...playOffFields,
  leagueId: z.string(),
  seasonId: z.string(),
  playOffId: z.string(),
  /** As a result's. */
  changeId: z.string(),
  changedBy: z.string(),
  changedAt: z.string(),
});

export type StoredPlayOff = z.infer<typeof StoredPlayOffSchema>;

/** A division and what's been played in it, in no particular order. */
export interface PlayedDivision {
  division: StoredDivision;
  results: StoredResult[];
}

/** The lists a league that has gone live is in: one or the other (D2). */
export type Listing = 'active' | 'finished';

/** A league in a list (D4): what the byListing index holds. */
export const LeagueSummarySchema = z.object({
  leagueId: z.string(),
  address: z.string(),
  name: z.string(),
  creatorName: z.string(),
  /** Null, in the caller's own list only, for a league with none yet. */
  season: z.object({ name: z.string(), status: StatusSchema }).nullable(),
  divisionCount: z.number().int(),
  teamCount: z.number().int(),
});

export type LeagueSummary = z.infer<typeof LeagueSummarySchema>;

/** Undefined for a league that's never gone live, which only its administrators can see. */
export function listingOf({ seasons }: StoredLeague): Listing | undefined {
  if (seasons.some((season) => season.status === 'live')) return 'active';
  return seasons.some((season) => season.status === 'complete') ? 'finished' : undefined;
}

/** The live season, or the completed one that started last (D31). For administrators, a draft if there's neither. */
export function currentSeason(league: StoredLeague): LeagueSeason | undefined {
  const withStatus = (status: SeasonStatus) => league.seasons.filter((season) => season.status === status);
  const latest = withStatus('complete').toSorted((a, b) => a.startDate.localeCompare(b.startDate)).at(-1);
  return withStatus('live')[0] ?? latest ?? withStatus('draft')[0];
}

export function creatorOf(league: StoredLeague): Administrator {
  return league.administrators.find((administrator) => administrator.isCreator)!;
}

export function toSummary(league: StoredLeague): LeagueSummary {
  const season = currentSeason(league);
  return {
    leagueId: league.leagueId,
    address: league.addresses[0]!,
    name: league.name,
    creatorName: creatorOf(league).name,
    season: season === undefined ? null : { name: season.name, status: season.status },
    divisionCount: season?.divisionCount ?? league.setup.divisions.length,
    teamCount: season?.teamCount ?? league.setup.divisions.flat().length,
  };
}

/** Where a league goes in a list: by name, then ID, as names needn't be unique. */
export function nameOrder(league: { name: string; leagueId: string }): string {
  return `${normaliseKey(league.name)}#${league.leagueId}`;
}

export type Role = 'creator' | 'administrator' | 'viewer';

/** None for someone who isn't signed in, whose subject is undefined. */
export function administratorFor(league: StoredLeague, subject: string | undefined): Administrator | undefined {
  return league.administrators.find((administrator) => administrator.subject === subject);
}

/** A league as GET /leagues/{leagueId} returns it. */
export interface LeagueView {
  leagueId: string;
  address: string;
  name: string;
  description: string;
  isPublic: boolean;
  creatorName: string;
  role: Role;
  /** A draft is there for administrators only (D11). */
  seasons: LeagueSeason[];
  /** The season to show first: null if there's none yet. */
  currentSeasonId: string | null;
  /** For administrators only. */
  manage: {
    version: number;
    oldAddresses: string[];
    administrators: { adminId: string; name: string; isCreator: boolean; isYou: boolean }[];
    /** Unused ones, for the creator only: null for other administrators. The code can't be shown again. */
    invitations: { invitationId: string; createdAt: string; expiresAt: string }[] | null;
    setup: StoredLeague['setup'];
    /** How many seasons can be created without another code. */
    seasonsAllowed: number;
  } | null;
}

/** What an invitation's link leads to, as POST /league-invitations/check returns it. */
export interface InvitationView {
  name: string;
  address: string;
  /** The caller already runs it: there's nothing to accept, and the invitation stays unused (D43). */
  isAdministrator: boolean;
}

/** Undefined if the caller may not know of it: one that's never gone live is its administrators' alone (D35). */
export function viewFor(league: StoredLeague, subject: string | undefined): LeagueView | undefined {
  const caller = administratorFor(league, subject);
  if (caller === undefined && listingOf(league) === undefined) return undefined;
  const [address, ...oldAddresses] = league.addresses;
  return {
    leagueId: league.leagueId,
    address: address!,
    name: league.name,
    description: league.description,
    isPublic: league.isPublic,
    creatorName: creatorOf(league).name,
    role: caller === undefined ? 'viewer' : caller.isCreator ? 'creator' : 'administrator',
    seasons: league.seasons.filter((season) => caller !== undefined || season.status !== 'draft'),
    currentSeasonId: currentSeason(league)?.seasonId ?? null,
    manage:
      caller === undefined
        ? null
        : {
            version: league.version,
            oldAddresses,
            administrators: league.administrators.map(({ adminId, name, isCreator, subject: theirs }) => ({
              adminId,
              name,
              isCreator,
              isYou: theirs === subject,
            })),
            invitations: caller.isCreator
              ? league.invitations.map(({ invitationId, createdAt, expiresAt }) => ({ invitationId, createdAt, expiresAt }))
              : null,
            setup: league.setup,
            seasonsAllowed: league.seasonsAllowed,
          },
  };
}

const PlaceFields = { position: z.number(), isShared: z.boolean() };
const PlayerFields = { ...PlaceFields, teamId: z.string(), player: z.string() };

/**
 * What someone who isn't signed in is shown of a league (D38). Everything they get is parsed by this schema or the next,
 * which drop any field not listed, however deep: nothing added to a league is public until it's added here.
 */
export const PublicLeagueSchema = z.object({
  leagueId: z.string(),
  address: z.string(),
  name: z.string(),
  description: z.string(),
  seasons: z.array(LeagueSeasonSchema),
  currentSeasonId: z.string().nullable(),
});

export type PublicLeague = z.infer<typeof PublicLeagueSchema>;

const PublicSideSchema = z.object({ teamId: z.string(), division: z.number(), name: z.string() });

/** What they're shown of a division. */
export const PublicDivisionSchema = z.object({
  season: z.object({
    seasonId: z.string(),
    name: z.string(),
    startDate: z.string(),
    status: StatusSchema,
    divisionCount: z.number(),
  }),
  division: z.number(),
  rules: z.object({ bestOf: z.number(), win: z.number(), draw: z.number().nullable() }),
  teams: z.array(z.object({ teamId: z.string(), name: z.string(), removal: RemovalSchema.optional() })),
  fixtures: z.array(
    z.object({
      fixtureId: z.string(),
      date: z.string(),
      homeId: z.string(),
      awayId: z.string(),
      isPostponed: z.literal(true).optional(),
      venue: z.string().optional(),
    }),
  ),
  freeWeeks: z.array(
    z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('break'), freeWeekId: z.string(), date: z.string(), title: z.string(), description: z.string() }),
      z.object({ kind: z.literal('team'), freeWeekId: z.string(), date: z.string(), teamId: z.string() }),
    ]),
  ),
  results: z.array(
    z.object({
      fixtureId: z.string(),
      score: z.object({ home: z.number(), away: z.number() }),
      oneEighties: z.array(z.object({ teamId: z.string(), player: z.string(), count: z.number() })),
      checkouts: z.array(z.object({ teamId: z.string(), player: z.string(), score: z.number() })),
      bestLegs: z.array(z.object({ teamId: z.string(), player: z.string(), darts: z.number() })),
    }),
  ),
  playOffs: z.array(
    z.object({
      playOffId: z.string(),
      title: z.string(),
      date: z.string(),
      bestOf: z.number(),
      home: PublicSideSchema,
      away: PublicSideSchema,
      venue: z.string().nullable(),
      result: z
        .object({
          score: z.object({ home: z.number(), away: z.number() }),
          oneEighties: z.array(z.object({ teamId: z.string(), player: z.string(), count: z.number() })),
          checkouts: z.array(z.object({ teamId: z.string(), player: z.string(), score: z.number() })),
          bestLegs: z.array(z.object({ teamId: z.string(), player: z.string(), darts: z.number() })),
        })
        .nullable(),
    }),
  ),
  standings: z.array(
    z.object({
      ...PlaceFields,
      teamId: z.string(),
      played: z.number(),
      won: z.number(),
      drawn: z.number(),
      lost: z.number(),
      gamesFor: z.number(),
      gamesAgainst: z.number(),
      gamesDifference: z.number(),
      points: z.number(),
    }),
  ),
  stats: z.object({
    most180s: z.array(z.object({ ...PlayerFields, count: z.number() })),
    highestCheckouts: z.array(z.object({ ...PlayerFields, score: z.number() })),
    bestLegs: z.array(z.object({ ...PlayerFields, darts: z.number() })),
  }),
});

export type PublicDivision = z.infer<typeof PublicDivisionSchema>;

/** One match's result, as a division lists it. */
export interface ResultView extends MatchResult {
  fixtureId: string;
  /** For administrators only: what to send to change it, and who last did (D23). */
  manage: { changeId: string; changedBy: string; changedAt: string } | null;
}

/** A play-off's team. */
export interface Side {
  /** With its division, as another's can have the same: "2/t3". */
  teamId: string;
  division: number;
  name: string;
}

/** A play-off, in the view of each division with a team in it. */
export interface PlayOffView {
  playOffId: string;
  title: string;
  date: string;
  bestOf: number;
  home: Side;
  away: Side;
  /** A neutral venue's name, or null at the home team's (D51). */
  venue: string | null;
  /** Its players' `teamId` is a side's. */
  result: MatchResult | null;
  /** For administrators only, as a result's. */
  manage: { changeId: string; changedBy: string; changedAt: string } | null;
}

/** One division of a season, as GET .../divisions/{division} returns it. */
export interface DivisionView {
  season: { seasonId: string; name: string; startDate: string; status: SeasonStatus; divisionCount: number };
  division: number;
  rules: Rules;
  teams: Team[];
  /** Every one, played or not, soonest first. */
  fixtures: Fixture[];
  /** Soonest first. */
  freeWeeks: FreeWeek[];
  /** In the order of their fixtures, without any that are void (D50). */
  results: ResultView[];
  /** Soonest first, played or not. They count in neither the matches nor the stats, only in the order of teams level on points (D48). */
  playOffs: PlayOffView[];
  standings: StandingsRow[];
  stats: DivisionStats;
  version: number;
}

/** Some divisions' teams as play-offs know them, by their IDs there. */
export function sidesIn(divisions: readonly StoredDivision[]): Map<string, Side> {
  return new Map(
    divisions.flatMap(({ division, teams }) =>
      teams.map(({ teamId, name }) => [sideId(division, teamId), { teamId: sideId(division, teamId), division, name }] as const),
    ),
  );
}

/** `playOffs` are the season's, and `sides` has the teams of those with one from this division. */
export function toDivisionView(
  season: StoredSeason,
  { division: stored, results }: PlayedDivision,
  isAdministrator: boolean,
  playOffs: readonly StoredPlayOff[],
  sides: ReadonlyMap<string, Side>,
): DivisionView {
  const { seasonId, name, startDate, status, fixtureCounts } = season;
  const { division, rules, teams, fixtures, freeWeeks, version } = stored;
  const byFixture = new Map(results.map((result) => [result.fixtureId, result]));
  const played = fixtures.flatMap(({ fixtureId, homeId, awayId }) => {
    const result = byFixture.get(fixtureId);
    return result === undefined || isVoid({ homeId, awayId }, teams, true) ? [] : [{ homeId, awayId, ...result }];
  });
  const shown = involving(playOffs, division);
  return {
    season: { seasonId, name, startDate, status, divisionCount: fixtureCounts.length },
    division,
    rules,
    teams,
    fixtures,
    freeWeeks,
    results: played.map(({ fixtureId, score, oneEighties, checkouts, bestLegs, changeId, changedBy, changedAt }) => ({
      fixtureId,
      score,
      oneEighties,
      checkouts,
      bestLegs,
      manage: isAdministrator ? { changeId, changedBy, changedAt } : null,
    })),
    playOffs: shown.map(({ playOffId, title, date, bestOf, homeId, awayId, venue, result, changeId, changedBy, changedAt }) => ({
      playOffId,
      title,
      date,
      bestOf,
      home: sides.get(homeId)!,
      away: sides.get(awayId)!,
      venue,
      result,
      manage: isAdministrator ? { changeId, changedBy, changedAt } : null,
    })),
    standings: standings(ranked(teams), played, rules, decidersOf(shown, division)),
    stats: divisionStats(played),
    version,
  };
}
