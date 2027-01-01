import { DELETED_PLAYER } from '@dartsy/shared/creator-names';
import { z } from 'zod';
import { type LivePublisher, NO_LIVE_PUBLISHER, announce } from './board-live';
import { logger } from './config';
import { type StoredCode, hashCode, isUsable } from '@dartsy/shared/creation-codes';
import { dealGroups, ORDER_OF_PLAY } from './group-draw';
import { refreshGroups, chooseMarker, moveInGroups } from './group-schedule';
import { groupTable, isSameSeats, levelSeats } from './group-table';
import { ADVANCING, GROUP_COUNTS, type GroupSettings, type GroupStage, MAX_GROUP_PLAYERS, MIN_GROUP_PLAYERS, fits, knockoutSize, planFor, undrawnStage } from './group-setup';
import { badRequest, conflict, forbidden, notFound } from '@dartsy/shared/http';
import { PRINTABLE, normaliseKey } from '@dartsy/shared/names';
import {
  type BoardStatus,
  type Format,
  type Result,
  type Scoring,
  type StoredTournament,
  type TournamentStatus,
  isValidResult,
} from './tournament-bracket';
import { NO_NOTIFIER, type RegistrationNotifier } from './registration-emails';
import { administratorFor, runs } from './tournament-administrators';
import { MAX_PLAYERS, MIN_PLAYERS, type Rng, makeDraw } from './tournament-draw';
import {
  type GroupTournament,
  areGroupsPlayed,
  bracketSizeOf,
  groupsOf,
  hasGroups,
  hasKnockoutStarted,
  isGroupMatch,
  knockoutOf,
  matchesOf,
  mayChangeResult,
  outcomeOf,
  placeOf,
} from './tournament-matches';
import { type PublicTournament, PublicTournamentSchema, requirePublic } from './tournament-public';
import {
  type Registration,
  type UndrawnTournament,
  forgetRegistrant,
  isUndrawn,
  maxPlayersOf,
  placesTaken,
  playerLimits,
  registrationFor,
  registrationsOf,
  settle,
} from './tournament-registrations';
import { type Destination, correctResult, isLive, isLocked, moveMatch, reschedule } from './tournament-schedule';
import { type TournamentView, toView } from './tournament-view';
import { type Venue, VenueNameSchema } from './venue';

/*
 * Knockout tournaments (spec: tournaments). Any signed-in player can read any tournament; only its creator, and the
 * administrators they've invited (spec: group-tournaments, D51; administrator-service.ts), can change it. A tournament is
 * created for a date and time, without a draw; it can be edited until the draw is made (spec: tournament-board-scoring,
 * D27-D32). The draw is made here, never in the browser, so it's the server's random
 * draw (D5). Each tournament is one item, changed by replacing it on condition that its version is the one the change
 * was made from (D12).
 *
 * A tournament can be scored on boards (spec: tournament-board-scoring): then every save also works out which match is
 * on which board (tournament-schedule.ts).
 *
 * It can have groups before its knockout (spec: group-tournaments): its matches are then both stages', and
 * tournament-matches.ts says which are which.
 */

export const NAME_MAX_LENGTH = 24;
export const TOURNAMENT_NAME_MAX_LENGTH = 40;
/** Tournaments in a page of a list. */
export const PAGE_SIZE = 30;

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long ago a tournament can start and still be entered: as it starts, or just after (D27). */
export const START_GRACE_MS = DAY_MS;
/**
 * How far ahead a tournament can start: a year (D27). The extra two days cover a leap year, and any time of day in any
 * time zone on this date next year, the last the UI offers.
 */
export const START_LIMIT_MS = 367 * DAY_MS;
/** How long after its start a tournament that was never drawn stays in the Upcoming tab (D32). */
export const UNDRAWN_LISTED_MS = DAY_MS;

/** "Bye" marks the empty slot, so it can't be a player's name. */
const isNotBye = (name: string) => name.toLowerCase() !== 'bye';

/** A player's name: trimmed, 1-24 printable characters, and not "Bye" (D3). */
export const PlayerNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(NAME_MAX_LENGTH)
  .regex(PRINTABLE)
  .refine(isNotBye, { message: '"Bye" is reserved for an empty slot' });

const TournamentNameSchema = z.string().trim().min(1).max(TOURNAMENT_NAME_MAX_LENGTH).regex(PRINTABLE);

/** An odd number of legs, 1 to 31, as the match wizard allows (D1). */
const BestOfSchema = z
  .number()
  .int()
  .min(1)
  .max(31)
  .refine((legs) => legs % 2 === 1, { message: 'Best of must be odd' });

export const FormatSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('fixed'), bestOf: BestOfSchema }),
  z.strictObject({
    kind: z.literal('byRound'),
    earlierRounds: BestOfSchema,
    quarterFinal: BestOfSchema,
    semiFinal: BestOfSchema,
    final: BestOfSchema,
  }),
]) satisfies z.ZodType<Format>;

const SideSchema = z.enum(['top', 'bottom']);

export const ResultSchema = z.union([
  z.strictObject({ top: z.number().int().min(0), bottom: z.number().int().min(0) }),
  z.strictObject({ walkover: SideSchema }),
]) satisfies z.ZodType<Result>;

/** True if no two names are the same, ignoring case. */
const allDifferent = (names: string[]) => new Set(names.map((name) => name.toLowerCase())).size === names.length;

/** Players entered by hand. The draw needs more (spec: tournament-registration). */
export const PlayersSchema = z
  .array(PlayerNameSchema)
  .max(MAX_PLAYERS)
  .refine(allDifferent, { message: 'Player names must all be different' });

/** An instant in UTC, rewritten as Date.toISOString has it, so that stored times sort as text. */
const StartsAtSchema = z.iso.datetime().transform((instant) => new Date(instant).toISOString());

export const MAX_BOARDS = 8;

const BoardCountSchema = z.number().int().min(1).max(MAX_BOARDS);

/** Play mode's starting scores. */
const StartingScoreSchema = z.union([z.literal(301), z.literal(501), z.literal(801), z.literal(1001)]);

/** Draw and scoring: its starting score, and how many boards there are (tournament-board-scoring, D1). */
const CreateScoringSchema = z.strictObject({
  startingScore: StartingScoreSchema,
  boardCount: BoardCountSchema,
  /** Draw, scoring & live viewing (spec: tournament-live-viewing, D4). Absent: not. */
  liveViewing: z.literal(true).optional(),
});

const GroupSettingsSchema = z.object({
  maxPlayers: z.number().int().min(MIN_GROUP_PLAYERS).max(MAX_GROUP_PLAYERS),
  groupCount: z.literal(GROUP_COUNTS),
  advancing: z.literal(ADVANCING),
  bestOf: BestOfSchema,
}) satisfies z.ZodType<GroupSettings>;

/**
 * Groups, then a knockout (spec: group-tournaments, D1): there's a board for each group, and live viewing is always on, so
 * a starting score is all that's left to choose about scoring.
 */
const GroupStageRequestSchema = z.strictObject({ ...GroupSettingsSchema.shape, startingScore: StartingScoreSchema });

type GroupStageRequest = z.infer<typeof GroupStageRequestSchema>;

/** The players can be split as asked (D4, D6): those entered, or if there are too few yet, the most there can be. */
const playersFit = ({ players, groupStage }: { players?: string[] | undefined; groupStage?: GroupStageRequest | undefined }) =>
  players === undefined ||
  groupStage === undefined ||
  fits(players.length < MIN_GROUP_PLAYERS ? groupStage.maxPlayers : players.length, groupStage);
const DOES_NOT_FIT = { message: "The players don't fit those groups" };

/** The most players in a knockout (spec: tournament-registration, Q6). */
const MaxPlayersSchema = z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS);

const hasOneMaximum = ({ maxPlayers, groupStage }: { maxPlayers?: number | undefined; groupStage?: GroupStageRequest | undefined }) =>
  maxPlayers === undefined || groupStage === undefined;
const TWO_MAXIMUMS = { message: 'Groups have a maximum of their own' };
const isWithinMaximum = ({ maxPlayers, players }: { maxPlayers?: number | undefined; players?: string[] | undefined }) =>
  maxPlayers === undefined || players === undefined || players.length <= maxPlayers;
const TOO_MANY = { message: 'More players than the maximum' };

/** More than any code: what can't be one is refused by creation-codes.ts, as an unknown one is. */
const CodeSchema = z.string().max(50);

/** POST /tournament-codes/check. */
export const CheckCodeRequestSchema = z.object({ code: CodeSchema });

/** POST /tournaments. The creator is always the caller, never the body. */
export const CreateTournamentRequestSchema = z.object({
  /** Made by the browser, so a resent create makes one tournament (D9). */
  tournamentId: z.uuid(),
  name: TournamentNameSchema,
  venueName: VenueNameSchema,
  startsAt: StartsAtSchema,
  format: FormatSchema,
  /** None if they're to register, or be added later. */
  players: PlayersSchema.default([]),
  /** A knockout's. Absent, as from an older app: the default, or as many as there are. */
  maxPlayers: MaxPlayersSchema.optional(),
  /** Absent, as from an app that can't show it: they can't (spec: tournament-registration, D24). */
  isRegistrationOpen: z.boolean().optional(),
  /** Absent: draw only. */
  scoring: CreateScoringSchema.optional(),
  /** Absent: a knockout alone. Instead of `scoring`. */
  groupStage: GroupStageRequestSchema.optional(),
  /** With groups only: whether anyone with the link can view it once it's drawn. Absent: they can (spec: group-tournaments, D30). */
  isPublic: z.boolean().optional(),
  /** Lets the caller create it, and is used up by it (spec: creation-codes, D1). */
  code: CodeSchema,
})
  .refine(playersFit, DOES_NOT_FIT)
  .refine(hasOneMaximum, TWO_MAXIMUMS)
  .refine(isWithinMaximum, TOO_MANY)
  .refine(({ scoring, groupStage }) => scoring === undefined || groupStage === undefined, {
    message: 'Groups are always scored on boards',
  })
  .refine(({ isPublic, groupStage }) => isPublic === undefined || groupStage !== undefined, {
    message: 'Only a tournament with groups can be public',
  });

export type CreateTournamentRequest = z.infer<typeof CreateTournamentRequestSchema>;

const VersionSchema = z.number().int().min(1);

/**
 * PUT /tournaments/{tournamentId}: the date, time and players, before the draw (D30). And for one with groups, always
 * those and the knockout's format, as a change of players can need other groups (spec: group-tournaments, D5). Players
 * are only for an app that changes them here, and only until someone registers (spec: tournament-registration).
 */
export const EditTournamentRequestSchema = z
  .object({
    startsAt: StartsAtSchema,
    players: PlayersSchema.optional(),
    maxPlayers: MaxPlayersSchema.optional(),
    groupStage: GroupStageRequestSchema.optional(),
    format: FormatSchema.optional(),
    expectedVersion: VersionSchema,
  })
  .refine(playersFit, DOES_NOT_FIT)
  .refine(hasOneMaximum, TWO_MAXIMUMS)
  .refine(isWithinMaximum, TOO_MANY)
  .refine(({ groupStage, format }) => (groupStage === undefined) === (format === undefined), {
    message: 'Groups and the knockout format are changed together',
  });

export type EditTournamentRequest = z.infer<typeof EditTournamentRequestSchema>;

/** POST /tournaments/{tournamentId}/draw. */
export const DrawRequestSchema = z.object({ expectedVersion: VersionSchema });

export type DrawRequest = z.infer<typeof DrawRequestSchema>;

/** PUT /tournaments/{tournamentId}/matches/{matchIndex}: a result, or null to clear one. */
export const RecordResultRequestSchema = z.object({ result: ResultSchema.nullable(), expectedVersion: VersionSchema });

export type RecordResultRequest = z.infer<typeof RecordResultRequestSchema>;

/** PUT /tournaments/{tournamentId}/players/{line}. */
export const RenamePlayerRequestSchema = z.object({ name: PlayerNameSchema, expectedVersion: VersionSchema });

export type RenamePlayerRequest = z.infer<typeof RenamePlayerRequestSchema>;

/** PUT /tournaments/{tournamentId}/boards. */
export const BoardCountRequestSchema = z.object({ boardCount: BoardCountSchema, expectedVersion: VersionSchema });

export type BoardCountRequest = z.infer<typeof BoardCountRequestSchema>;

/** PUT /tournaments/{tournamentId}/matches/{matchIndex}/schedule. */
export const MoveMatchRequestSchema = z.object({
  to: z.union([z.enum(['queue', 'hold']), z.strictObject({ board: BoardCountSchema })]) satisfies z.ZodType<Destination>,
  expectedVersion: VersionSchema,
});

export type MoveMatchRequest = z.infer<typeof MoveMatchRequestSchema>;

/** PUT /tournaments/{tournamentId}/visibility. */
export const VisibilityRequestSchema = z.object({ isPublic: z.boolean(), expectedVersion: VersionSchema });

export type VisibilityRequest = z.infer<typeof VisibilityRequestSchema>;

/** A player, by their seat in the groups. */
const SeatSchema = z.number().int().min(0).max(MAX_GROUP_PLAYERS - 1);

/** PUT /tournaments/{tournamentId}/groups/{group}/bull: those who were level, in the order they finished, nearest first. */
export const RecordBullRequestSchema = z.object({ seats: z.array(SeatSchema).max(MAX_GROUP_PLAYERS), expectedVersion: VersionSchema });

export type RecordBullRequest = z.infer<typeof RecordBullRequestSchema>;

/** PUT /tournaments/{tournamentId}/matches/{matchIndex}/marker. */
export const ChooseMarkerRequestSchema = z.object({
  marker: z.union([SeatSchema, z.literal('volunteer')]),
  expectedVersion: VersionSchema,
});

export type ChooseMarkerRequest = z.infer<typeof ChooseMarkerRequestSchema>;

/** DELETE /tournaments/{tournamentId}/players/{line}. */
export const RemovePlayerRequestSchema = z.object({ expectedVersion: VersionSchema });

export type RemovePlayerRequest = z.infer<typeof RemovePlayerRequestSchema>;

const StatusSchema = z.enum(['upcoming', 'inProgress', 'complete']);

const ScoringSchema = z.object({
  startingScore: z.number().int(),
  boardCount: z.number().int(),
  schedule: z.record(
    z.string(),
    z.discriminatedUnion('state', [
      z.object({ board: z.number().int(), state: z.literal('waiting') }),
      z.object({ board: z.number().int(), state: z.literal('live'), attempt: z.number().int() }),
    ]),
  ),
  held: z.array(z.number().int()),
  scored: z.array(z.number().int()),
  corrected: z.array(z.number().int()),
  liveViewing: z.literal(true).optional(),
}) satisfies z.ZodType<Scoring>;

const TotalsSchema = z.tuple([z.number().int(), z.number().int()]);

const GroupStageSchema = GroupSettingsSchema.extend({
  groups: z.array(z.array(z.string())),
  // Tournaments made before groups were played on boards have none of these.
  removed: z.array(z.number().int()).default([]),
  bulls: z.array(z.array(z.number().int())).default([]),
  markers: z.record(z.string(), z.union([z.number().int(), z.literal('volunteer')])).default({}),
  finished: z.array(z.number().int()).default([]),
  totals: z.record(z.string(), z.object({ top: TotalsSchema, bottom: TotalsSchema })).default({}),
}) satisfies z.ZodType<GroupStage>;

/** A stored item, checked when it's read: a corrupt item fails loudly rather than drawing a wrong bracket. */
export const StoredTournamentSchema = z.object({
  tournamentId: z.string(),
  creatorSubject: z.string(),
  creatorName: z.string(),
  name: z.string(),
  venueKey: z.string(),
  venueName: z.string(),
  createdAt: z.string(),
  startsAt: z.string(),
  format: FormatSchema,
  players: z.array(z.string()).optional(),
  lines: z.array(z.string().nullable()),
  results: z.array(ResultSchema.nullable()),
  playerCount: z.number().int(),
  status: StatusSchema,
  champion: z.string().optional(),
  scoring: ScoringSchema.optional(),
  groupStage: GroupStageSchema.optional(),
  isPublic: z.boolean().optional(),
  administrators: z.array(z.object({ adminId: z.string(), subject: z.string(), name: z.string() })).optional(),
  invitations: z
    .array(z.object({ invitationId: z.string(), codeHash: z.string(), createdAt: z.string(), expiresAt: z.string() }))
    .optional(),
  maxPlayers: z.number().int().optional(),
  isRegistrationOpen: z.boolean().optional(),
  registrations: z
    .array(
      z.object({
        registrationId: z.string(),
        subject: z.string(),
        name: z.string(),
        state: z.enum(['registered', 'confirmed', 'reserve']),
      }) satisfies z.ZodType<Registration>,
    )
    .optional(),
  sameSince: z.number().int().optional(),
  version: z.number().int(),
}) satisfies z.ZodType<StoredTournament>;

/** A tournament in a list: what the indexes project (D8). */
export interface TournamentSummary {
  tournamentId: string;
  name: string;
  venueKey: string;
  venueName: string;
  creatorName: string;
  startsAt: string;
  playerCount: number;
  status: TournamentStatus;
  champion: string | null;
}

const SummarySchema = z.object({
  tournamentId: z.string(),
  name: z.string(),
  venueKey: z.string(),
  venueName: z.string(),
  creatorName: z.string(),
  startsAt: z.string(),
  playerCount: z.number().int(),
  status: StatusSchema,
  champion: z.string().nullable(),
});

/** An index item as a list entry: only the fields a list returns. */
export function toSummary(item: { [key: string]: unknown } | StoredTournament): TournamentSummary {
  const fields = item as Record<string, unknown>;
  return SummarySchema.parse({
    tournamentId: fields.tournamentId,
    name: fields.name,
    venueKey: fields.venueKey,
    venueName: fields.venueName,
    creatorName: fields.creatorName,
    startsAt: fields.startsAt,
    playerCount: fields.playerCount,
    status: fields.status,
    champion: fields.champion ?? null,
  });
}

/** Where a page of a list ends: its last tournament's start and ID. */
export interface TournamentKey {
  startsAt: string;
  tournamentId: string;
}

/**
 * A tournament's place in every list: by its start, then its ID. Many start at the same moment (7 pm), and an index
 * gives no order to items whose sort keys are equal, so the ID is part of the key: then every list has one order, and
 * a page carries on exactly where the last one ended, even one merged from two queries (D32).
 */
export function startOrder({ startsAt, tournamentId }: TournamentKey): string {
  return `${startsAt}#${tournamentId}`;
}

/** The place after every tournament starting at `instant` and before any later one: "$" is the character after "#". */
function endOf(instant: number): string {
  return `${new Date(instant).toISOString()}$`;
}

/** Part of a list: at most `limit` tournaments past the place `from` (a startOrder), going the way of `order`. */
export interface ListRange {
  order: 'soonestFirst' | 'latestFirst';
  from?: string | undefined;
  limit: number;
}

const TabSchema = z.enum(['live', 'upcoming', 'results']);

/** A match whose scores a change throws away, and the board it was live on, if it was. */
export interface DiscardedScores {
  matchIndex: number;
  board?: number;
}

export interface TournamentRepository {
  /**
   * Stores a new tournament, uses up the code it's made with, and counts it at its venue, adding the venue if it's new:
   * all of it or none. A taken ID is said first, so that a resend can find what it made.
   */
  create(tournament: StoredTournament, codeHash: string): Promise<'created' | 'idTaken' | 'codeRefused'>;
  /** Strongly consistent: a code can be checked the moment it's made. */
  findCode(codeHash: string): Promise<StoredCode | undefined>;
  /**
   * A tournament by ID. Eventually consistent unless `consistent`: viewing can be a moment behind, at half the cost,
   * but a change must check the version as it is now, or a save just after another would be refused (a false 409).
   */
  find(tournamentId: string, consistent?: boolean): Promise<StoredTournament | undefined>;
  /**
   * Replaces a tournament if its stored version is still `expectedVersion`. False if it isn't (or it's gone). Any
   * `discarded` scores go in the same write, so stats are never left for a result they don't match.
   */
  replace(tournament: StoredTournament, expectedVersion: number, discarded?: DiscardedScores): Promise<boolean>;
  /** A scored tournament's boards: those that have ever been paired, or asked to be. */
  boards(tournamentId: string): Promise<BoardStatus[]>;
  /** Deletes all of a tournament's boards and scores. Throws if any are left: doing it again carries on. */
  deleteScores(tournamentId: string): Promise<void>;
  /**
   * Replaces a tournament that `subject` has just become, or stopped being, an administrator of, as `replace` does; and in
   * the same write, notes or forgets that they help to run it.
   */
  addAdministrator(tournament: StoredTournament, expectedVersion: number, subject: string): Promise<boolean>;
  removeAdministrator(tournament: StoredTournament, expectedVersion: number, subject: string): Promise<boolean>;
  /** The IDs of every tournament someone else created that they help to run. Strongly consistent. */
  findIdsByAdministrator(subject: string): Promise<string[]>;
  /** Forgets that someone helps to run a tournament that has gone. */
  forgetAdministration(tournamentId: string, subject: string): Promise<void>;
  /** As for administrators, when `subject` registers, or comes off any of the lists (spec: tournament-registration, D35). */
  addRegistration(tournament: StoredTournament, expectedVersion: number, subject: string): Promise<boolean>;
  removeRegistration(tournament: StoredTournament, expectedVersion: number, subject: string): Promise<boolean>;
  /** The IDs of every tournament someone registered for, and some since drawn or deleted. Strongly consistent. */
  findIdsByRegistrant(subject: string): Promise<string[]>;
  /** Forgets that someone registered for a tournament that has been drawn or has gone. */
  forgetRegistration(tournamentId: string, subject: string): Promise<void>;
  /** Deletes a tournament, with the notes of who helps to run it, and takes it off its venue's count. */
  delete(tournament: StoredTournament): Promise<void>;
  /** The tournaments with a status, by start. */
  listByStatus(status: TournamentStatus, range: ListRange): Promise<TournamentSummary[]>;
  /** A venue's tournaments, whatever their status, by start. */
  listByVenue(venueKey: string, range: ListRange): Promise<TournamentSummary[]>;
  /** The IDs of every tournament someone created, in no particular order. Eventually consistent. */
  findIdsByCreator(subject: string): Promise<string[]>;
  /** A venue, by its key. */
  findVenue(venueKey: string): Promise<Venue | undefined>;
  /** Every venue. */
  venues(): Promise<Venue[]>;
}

export interface TournamentPage {
  tournaments: TournamentSummary[];
  /** Pass as ?cursor= for the next page; null when there are no more. */
  nextCursor: string | null;
}

const CursorSchema = z.object({ startsAt: z.string().min(1), tournamentId: z.string().min(1) });

export function encodeCursor(key: TournamentKey): string {
  return Buffer.from(JSON.stringify({ startsAt: key.startsAt, tournamentId: key.tournamentId })).toString('base64url');
}

/** The key a cursor names. Throws 400 for anything this service didn't hand out. */
export function decodeCursor(cursor: string): TournamentKey {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    // Not JSON: left undefined, which the schema rejects below.
  }
  const result = CursorSchema.safeParse(value);
  if (!result.success) {
    throw badRequest(`Malformed cursor: ${cursor}`);
  }
  return result.data;
}

const TournamentIdSchema = z.uuid();
/** How long one request goes on taking a name off tournaments: the function has 10 seconds. */
export const FORGET_BUDGET_MS = 5_000;
/** How often a change that isn't based on what the caller saw is tried, when someone else changes the tournament meanwhile. */
const SAVE_ATTEMPTS = 3;
/** Whoever isn't signed in: no account has this subject. */
const NOBODY = '';
const IndexSchema = z.string().regex(/^(0|[1-9]\d{0,3})$/).transform(Number);

export class TournamentService {
  constructor(
    private readonly repository: TournamentRepository,
    private readonly rng: Rng,
    private readonly clock: () => Date = () => new Date(),
    /** Tells a live-viewing tournament's viewers when a match is stopped (spec: tournament-live-viewing, D10). */
    private readonly publisher: LivePublisher = NO_LIVE_PUBLISHER,
    /** Emails whoever gets a place from the reserve list (spec: tournament-registration, D26). */
    private readonly notifier: RegistrationNotifier = NO_NOTIFIER,
  ) {}

  /**
   * Stores the tournament, not drawn yet (D28). A resend of the same create returns the tournament it made, rather
   * than making a second, and needs no second code. The venue's first spelling is kept: a tournament at "the crown" goes under "The Crown".
   */
  async create(subject: string, creatorName: string, request: CreateTournamentRequest): Promise<TournamentView> {
    const codeHash = hashCode(request.code, 'tournament');
    if (codeHash === undefined) throw forbidden('Not a tournament code');
    this.requireStartInRange(request.startsAt);
    const venueKey = normaliseKey(request.venueName);
    const venue = await this.repository.findVenue(venueKey);
    const tournament = settle({
      tournamentId: request.tournamentId,
      creatorSubject: subject,
      creatorName,
      name: request.name,
      venueKey,
      venueName: venue?.displayName ?? request.venueName,
      createdAt: this.clock().toISOString(),
      startsAt: request.startsAt,
      format: request.format,
      players: request.players,
      lines: [],
      results: [],
      playerCount: request.players.length,
      status: 'upcoming',
      version: 1,
      ...(request.scoring !== undefined && {
        scoring: { ...request.scoring, schedule: {}, held: [], scored: [], corrected: [] },
      }),
      ...(request.groupStage !== undefined && { ...undrawnGroups(request.groupStage), isPublic: request.isPublic ?? true }),
      ...(request.maxPlayers !== undefined && { maxPlayers: request.maxPlayers }),
      ...(request.isRegistrationOpen !== undefined && { isRegistrationOpen: request.isRegistrationOpen }),
    });
    const outcome = await this.repository.create(tournament, codeHash);
    if (outcome === 'created') {
      logger.info(`Tournament ${tournament.tournamentId} created`, {
        event: 'tournament_created',
        tournamentId: tournament.tournamentId,
      });
      return toView(tournament, subject);
    }
    if (outcome === 'codeRefused') throw forbidden("The code can't be used");
    // Just written, perhaps by this request's first attempt: read it as it is now.
    const stored = await this.repository.find(request.tournamentId, true);
    if (stored?.creatorSubject !== subject) {
      throw conflict(`Tournament ${request.tournamentId} already exists`);
    }
    return this.view(stored, subject);
  }

  /** Whether a code can be used, which doesn't use it. A 404 whatever the reason it can't be (spec: creation-codes, D16). */
  async checkCode({ code }: z.infer<typeof CheckCodeRequestSchema>): Promise<void> {
    const codeHash = hashCode(code, 'tournament');
    const stored = codeHash === undefined ? undefined : await this.repository.findCode(codeHash);
    if (!isUsable(stored, this.clock().toISOString())) throw notFound('No such code can be used');
  }

  /** Any signed-in caller may read any tournament (D10). */
  async find(tournamentId: string, subject: string): Promise<TournamentView> {
    return this.view(await loadTournament(this.repository, tournamentId), subject);
  }

  /**
   * A tournament for someone who isn't signed in (spec: group-tournaments, D30, D31), read as it is now: making it private
   * takes effect at once.
   */
  async findPublic(tournamentId: string): Promise<PublicTournament> {
    const tournament = await loadPublicTournament(this.repository, tournamentId);
    return PublicTournamentSchema.parse(await this.view(tournament, NOBODY));
  }

  /** Whether anyone with the link can view it once it's drawn (D30): changed at any time. Its administrators only. */
  async setVisibility(tournamentId: string, subject: string, request: VisibilityRequest): Promise<TournamentView> {
    const tournament = requireGroups(await this.loadToChange(tournamentId, subject, request.expectedVersion));
    const { isPublic } = request;
    const view = await this.save(tournament, { ...tournament, isPublic }, subject);
    logger.info(`Tournament ${tournamentId} is ${isPublic ? 'public' : 'private'}`, { event: 'tournament_visibility_changed', tournamentId });
    return view;
  }

  /**
   * Changes the date, time and maximum before the draw (D30), and for one with groups everything about them. Made again if
   * someone registers meanwhile (spec: tournament-registration, D34). Its administrators only.
   */
  async edit(tournamentId: string, subject: string, request: EditTournamentRequest): Promise<TournamentView> {
    const view = await untilSaved(`Tournament ${tournamentId}`, async () => {
      const tournament = requireUndrawn(await this.loadToChange(tournamentId, subject, request.expectedVersion));
      // A start that isn't being changed may have passed: a player can still drop out before a late draw.
      if (request.startsAt !== tournament.startsAt) this.requireStartInRange(request.startsAt);
      const { startsAt, players = tournament.players, groupStage, format = tournament.format, maxPlayers = tournament.maxPlayers } = request;
      if ((groupStage === undefined) !== (tournament.groupStage === undefined)) {
        throw badRequest(`Tournament ${tournamentId} can't gain or lose its groups`);
      }
      if (request.players !== undefined && registrationsOf(tournament).length > 0) {
        throw badRequest(`Players have registered for tournament ${tournamentId}, so they can't all be replaced`);
      }
      if (request.maxPlayers !== undefined && groupStage !== undefined) throw badRequest('Groups have a maximum of their own');
      const edited = {
        ...tournament,
        startsAt,
        players,
        format,
        ...(maxPlayers !== undefined && { maxPlayers }),
        ...(groupStage !== undefined && undrawnGroups(request.players === undefined ? withChoice(tournament, groupStage) : groupStage)),
      };
      const settled = settle(requireRoom(tournament, edited));
      const saved = await this.trySave(tournament, settled, subject);
      if (saved !== undefined) await this.notifier.changed(tournament, settled, subject);
      return saved;
    });
    logger.info(`Tournament ${tournamentId} edited`, { event: 'tournament_edited', tournamentId });
    return view;
  }

  /**
   * Makes the draw (D28), from the players confirmed, at any time before or after the start. Once only: a second request
   * names the version before the draw, so it's a 409, and the first draw is kept. Anyone who registered and wasn't
   * confirmed is left out, and everyone's registration is forgotten (spec: tournament-registration, D22, D23). Its
   * administrators only.
   */
  async draw(tournamentId: string, subject: string, request: DrawRequest): Promise<TournamentView> {
    const view = await untilSaved(`Tournament ${tournamentId}`, async () => {
      const tournament = requireUndrawn(await this.loadToChange(tournamentId, subject, request.expectedVersion));
      const { players, maxPlayers: _max, isRegistrationOpen: _open, registrations: _registrations, ...rest } = tournament;
      const { groupStage } = tournament;
      if (players.length < playerLimits(tournament).min) {
        throw badRequest(`Tournament ${tournamentId} has only ${players.length} players confirmed`);
      }
      const drawn = groupStage === undefined ? this.drawBracket(players) : await this.drawGroups(tournament, groupStage, players);
      return this.trySave(tournament, { ...rest, playerCount: players.length, ...drawn }, subject);
    });
    logger.info(`Tournament ${tournamentId} drawn`, { event: 'tournament_drawn', tournamentId });
    return view;
  }

  private drawBracket(players: readonly string[]): Pick<StoredTournament, 'lines' | 'results'> {
    const lines = makeDraw(players, this.rng);
    return { lines, results: Array(lines.length - 1).fill(null) };
  }

  /** The groups and their matches (spec: group-tournaments, D6, D7). Every board must be paired, as each has a group waiting. */
  private async drawGroups(
    { tournamentId, scoring }: StoredTournament,
    chosen: GroupStage,
    players: readonly string[],
  ): Promise<Pick<StoredTournament, 'groupStage' | 'results' | 'scoring'>> {
    const groupStage = { ...chosen, ...planFor(players.length, chosen) };
    const { groupCount } = groupStage;
    const boards = await this.repository.boards(tournamentId);
    const paired = boards.filter(({ board, paired }) => paired && board <= groupCount);
    if (paired.length < groupCount) {
      throw badRequest(`Only ${paired.length} of tournament ${tournamentId}'s ${groupCount} boards are paired`);
    }
    const groups = dealGroups(players, groupCount, this.rng);
    const groupMatches = groups.flatMap((group) => ORDER_OF_PLAY[group.length]!).length;
    return {
      groupStage: { ...groupStage, groups },
      results: Array(knockoutSize(groupStage) - 1 + groupMatches).fill(null),
      scoring: { ...scoring!, boardCount: groupCount },
    };
  }

  /** Enters, changes (D12, D13, D29) or, with a null result, clears a match's result. Its administrators only. */
  async recordResult(
    tournamentId: string,
    matchIndex: string,
    subject: string,
    request: RecordResultRequest,
  ): Promise<TournamentView> {
    const tournament = await this.loadToChange(tournamentId, subject, request.expectedVersion);
    const index = parseIndex(matchIndex, tournament.results.length, 'match');
    if (!mayChangeResult(tournament, index) || (request.result === null && tournament.results[index] === null)) {
      throw badRequest(`Match ${index} of tournament ${tournamentId} can't be changed now`);
    }
    if (request.result !== null) {
      const { bestOf } = placeOf(tournament, index);
      if (!isValidResult(request.result, bestOf)) {
        throw badRequest(`Not a possible result in a best of ${bestOf}`);
      }
    }
    const { scoring } = tournament;
    const results = tournament.results.with(index, request.result);
    if (scoring === undefined) {
      return this.save(tournament, { ...tournament, results }, subject);
    }
    // A group match has no one match after it: mayChangeResult has checked them all.
    if (isGroupMatch(tournament, index) ? isLive(scoring, index) : isLocked(scoring, index, bracketSizeOf(tournament))) {
      throw badRequest(`Match ${index} of tournament ${tournamentId}, or the one after it, is being played on a board`);
    }
    const corrected = correctResult(scoring, index, tournament.results[index]!, request.result);
    return this.save(
      tournament,
      { ...tournament, results, scoring: corrected },
      subject,
      corrected === scoring ? undefined : { matchIndex: index },
    );
  }

  /**
   * Opens or closes boards (tournament-board-scoring, D9): always 1 to the count, so the highest close first. Until the
   * tournament is complete. Its administrators only.
   */
  async setBoardCount(tournamentId: string, subject: string, request: BoardCountRequest): Promise<TournamentView> {
    const tournament = await this.loadToChange(tournamentId, subject, request.expectedVersion);
    const scoring = requireScoring(tournament);
    if (tournament.status === 'complete') {
      throw badRequest(`Tournament ${tournamentId} is complete`);
    }
    // Until then there's one for each group (spec: group-tournaments, D20).
    if (!areGroupsPlayed(tournament)) throw badRequest(`Tournament ${tournamentId} hasn't finished its groups`);
    const { boardCount } = request;
    const view = await this.save(tournament, { ...tournament, scoring: { ...scoring, boardCount } }, subject);
    logger.info(`Tournament ${tournamentId} has ${boardCount} boards`, { event: 'tournament_boards_changed', tournamentId });
    return view;
  }

  /**
   * Puts a match on hold, back in the queue or on a board (tournament-board-scoring, D5). Holding a live match abandons
   * it, and its scores are thrown away (R12). Its administrators only.
   */
  async moveMatch(
    tournamentId: string,
    matchIndex: string,
    subject: string,
    request: MoveMatchRequest,
  ): Promise<TournamentView> {
    const tournament = await this.loadToChange(tournamentId, subject, request.expectedVersion);
    const scoring = requireScoring(tournament);
    const index = parseIndex(matchIndex, tournament.results.length, 'match');
    const move = () => {
      if (hasGroups(tournament)) return moveInGroups(tournament, index, request.to);
      const moved = moveMatch(scoring, index, request.to);
      return moved && { ...tournament, scoring: moved };
    };
    const moved = matchesOf(tournament)[index]!.state === 'ready' ? move() : undefined;
    if (moved === undefined) {
      throw badRequest(`Match ${index} of tournament ${tournamentId} can't be moved there now`);
    }
    const entry = scoring.schedule[index];
    const abandoned = entry?.state === 'live' ? { matchIndex: index, board: entry.board, attempt: entry.attempt } : undefined;
    const view = await this.save(tournament, moved, subject, abandoned);
    if (abandoned !== undefined) {
      logger.info(`Match ${index} of tournament ${tournamentId} abandoned`, { event: 'board_match_abandoned', tournamentId });
      await announce(this.publisher, tournament, index, { type: 'stopped', attempt: abandoned.attempt });
    }
    return view;
  }

  /** Corrects a player's name (D28): any player's line, or their seat in the groups, at any time. Its administrators only. */
  async renamePlayer(
    tournamentId: string,
    line: string,
    subject: string,
    request: RenamePlayerRequest,
  ): Promise<TournamentView> {
    const tournament = await this.loadToChange(tournamentId, subject, request.expectedVersion);
    const { groupStage } = tournament;
    const before = groupStage === undefined ? tournament.lines : groupStage.groups.flat();
    const lineIndex = parseIndex(line, before.length, 'line');
    if (before[lineIndex] === null) {
      throw badRequest(`Line ${lineIndex} of tournament ${tournamentId} is a bye`);
    }
    const lines = before.with(lineIndex, request.name);
    const names = lines.filter((name) => name !== null);
    if (!allDifferent(names)) {
      throw badRequest(`Another player in tournament ${tournamentId} has that name`);
    }
    if (groupStage !== undefined) {
      const groups = groupStage.groups.map((group) => names.splice(0, group.length));
      return this.save(tournament, { ...tournament, groupStage: { ...groupStage, groups } }, subject);
    }
    return this.save(tournament, { ...tournament, lines }, subject);
  }

  /**
   * Who was nearest the bull, of players nothing else separates (spec: group-tournaments, D35): only when it decides who
   * goes through, or to where, and until the knockout starts (D36, D37). Its administrators only.
   */
  async recordBull(tournamentId: string, group: string, subject: string, request: RecordBullRequest): Promise<TournamentView> {
    const tournament = requireGroups(await this.loadToChange(tournamentId, subject, request.expectedVersion));
    const { groupStage, results } = tournament;
    const { seats } = request;
    // Numbered from 1.
    const one = groupsOf(groupStage, results)[parseIndex(group, groupStage.groups.length + 1, 'group') - 1];
    // As they are without any thrown for already, so that it can be changed.
    const level = one === undefined ? [] : levelSeats(one, groupTable(one, { ...groupStage, bulls: [] }), groupStage.advancing);
    if (hasKnockoutStarted(tournament) || !level.some((those) => isSameSeats(those, seats))) {
      throw badRequest(`Those players of tournament ${tournamentId} don't need nearest the bull now`);
    }
    const bulls = [...groupStage.bulls.filter((bull) => !isSameSeats(bull, seats)), seats];
    return this.save(tournament, { ...tournament, groupStage: { ...groupStage, bulls } }, subject);
  }

  /** Chooses who marks a match that's ready (spec: group-tournaments, D45), or is being played. Its administrators only. */
  async chooseMarker(tournamentId: string, matchIndex: string, subject: string, request: ChooseMarkerRequest): Promise<TournamentView> {
    const tournament = requireGroups(await this.loadToChange(tournamentId, subject, request.expectedVersion));
    const { marker } = request;
    const index = parseIndex(matchIndex, tournament.results.length, 'match');
    const isPlayer = marker === 'volunteer' || marker < tournament.playerCount;
    const isReady = matchesOf(tournament)[index]!.state === 'ready';
    const chosen = isPlayer && isReady ? chooseMarker(tournament, index, marker) : undefined;
    if (chosen === undefined) throw badRequest(`${marker} can't mark match ${index} of tournament ${tournamentId} now`);
    return this.save(tournament, chosen, subject);
  }

  /**
   * Takes a player out of their group after the draw (spec: group-tournaments, D15): none of their matches count, played or
   * not. Until the knockout starts. Its administrators only.
   */
  async removePlayer(tournamentId: string, line: string, subject: string, request: RemovePlayerRequest): Promise<TournamentView> {
    const tournament = requireGroups(await this.loadToChange(tournamentId, subject, request.expectedVersion));
    const { groupStage, results, scoring } = tournament;
    const seat = parseIndex(line, groupStage.groups.flat().length, 'line');
    // Undefined if they've been removed already.
    const group = groupsOf(groupStage, results).find(({ seats }) => seats.some((player) => player.seat === seat));
    const isPlaying = group?.matches.some(({ match, top, bottom }) => (top === seat || bottom === seat) && isLive(scoring, match.index));
    if (group === undefined || isPlaying || group.seats.length <= groupStage.advancing || hasKnockoutStarted(tournament)) {
      throw badRequest(`Player ${seat} of tournament ${tournamentId} can't be removed now`);
    }
    const removed = [...groupStage.removed, seat];
    const view = await this.save(tournament, { ...tournament, groupStage: { ...groupStage, removed } }, subject);
    logger.info(`Player ${seat} of tournament ${tournamentId} removed`, { event: 'tournament_player_removed', tournamentId });
    return view;
  }

  /** The creator only. */
  async delete(tournamentId: string, subject: string): Promise<void> {
    // As it is now, so that nobody who has just accepted an invitation is left out of what's deleted.
    const tournament = await loadTournament(this.repository, tournamentId, true);
    requireCreator(tournament, subject);
    // First, so that a delete that fails part way can be sent again: the tournament is still there to find.
    if (tournament.scoring !== undefined) await this.repository.deleteScores(tournamentId);
    await this.repository.delete(tournament);
    logger.info(`Tournament ${tournamentId} deleted`, { event: 'tournament_deleted', tournamentId });
  }

  /**
   * A tab of the list (D32). Live: drawn, its start reached, not finished; latest start first. Upcoming: not drawn, or
   * drawn but not due to start yet; soonest first. Results: finished; latest start first.
   */
  async list(tab: string | undefined, cursor: string | undefined): Promise<TournamentPage> {
    const parsed = TabSchema.safeParse(tab);
    if (!parsed.success) throw badRequest(`No tab ${tab}`);
    const from = cursor === undefined ? undefined : startOrder(decodeCursor(cursor));
    const now = this.clock().getTime();
    switch (parsed.data) {
      case 'live':
        return page(await this.repository.listByStatus('inProgress', latestFirst(earlier(endOf(now), from))));
      case 'upcoming':
        return page(await this.upcoming(from, now));
      case 'results':
        return page(await this.repository.listByStatus('complete', latestFirst(from)));
    }
  }

  /**
   * Two queries, merged by start: the undrawn, and those drawn before their start. An undrawn one is dropped a day
   * after its start, or abandoned ones would head the list for good.
   */
  private async upcoming(from: string | undefined, now: number): Promise<TournamentSummary[]> {
    const [undrawn, drawn] = await Promise.all([
      this.repository.listByStatus('upcoming', soonestFirst(later(endOf(now - UNDRAWN_LISTED_MS), from))),
      this.repository.listByStatus('inProgress', soonestFirst(later(endOf(now), from))),
    ]);
    // Stryker disable next-line EqualityOperator: no two tournaments have the same place, so <= is the same.
    return [...undrawn, ...drawn].sort((a, b) => (startOrder(a) < startOrder(b) ? -1 : 1));
  }

  /** One venue's tournaments, latest start first. An unknown venue has none. */
  async listByVenue(venueKey: string, cursor: string | undefined): Promise<TournamentPage> {
    const from = cursor === undefined ? undefined : startOrder(decodeCursor(cursor));
    return page(await this.repository.listByVenue(venueKey, latestFirst(from)));
  }

  venues(): Promise<Venue[]> {
    return this.repository.venues();
  }

  private async loadToChange(tournamentId: string, subject: string, expectedVersion: number): Promise<StoredTournament> {
    const tournament = await loadTournament(this.repository, tournamentId, true);
    requireAdministrator(tournament, subject);
    // Someone registering since doesn't make it stale: that changes nothing the caller is changing.
    if (expectedVersion > tournament.version || expectedVersion < (tournament.sameSince ?? tournament.version)) {
      throw conflict(`Tournament ${tournamentId} is at version ${tournament.version}, not ${expectedVersion}`);
    }
    return tournament;
  }

  private view(tournament: StoredTournament, subject: string): Promise<TournamentView> {
    return viewFor(this.repository, tournament, subject);
  }

  private requireStartInRange(startsAt: string): void {
    const ahead = Date.parse(startsAt) - this.clock().getTime();
    if (ahead < -START_GRACE_MS || ahead > START_LIMIT_MS) {
      throw badRequest(`A tournament can't start at ${startsAt}`);
    }
  }

  /**
   * Takes someone's name and account off the tournaments they created or help to run (spec: group-tournaments, D58), and
   * off those they've registered for (spec: tournament-registration, D37), as they're deleting their account: the
   * tournaments stay, for everyone else. False if there's more than fits in one
   * request: the same request again carries on.
   */
  async forgetPlayer(subject: string): Promise<boolean> {
    const started = this.clock().getTime();
    const [created, helped, registered] = await Promise.all([
      this.repository.findIdsByCreator(subject),
      this.repository.findIdsByAdministrator(subject),
      this.repository.findIdsByRegistrant(subject),
    ]);
    const steps = [
      ...created.map((id) => ({ id, forget: () => this.forgetCreatorOf(id, subject) })),
      ...helped.map((id) => ({ id, forget: () => this.forgetAdministratorOf(id, subject) })),
      ...registered.map((id) => ({ id, forget: () => this.forgetRegistrantOf(id, subject) })),
    ];
    for (const { id, forget } of steps) {
      if (this.clock().getTime() - started >= FORGET_BUDGET_MS) return false;
      await untilSaved(`Tournament ${id}`, async () => (await forget()) || undefined);
    }
    return true;
  }

  /** False if someone else's change got in first. */
  private async forgetCreatorOf(tournamentId: string, subject: string): Promise<boolean> {
    const tournament = await this.repository.find(tournamentId, true);
    // Deleted, or already done: the index can be a moment behind.
    if (tournament?.creatorSubject !== subject) return true;
    const { version } = tournament;
    const forgotten = { ...tournament, creatorSubject: DELETED_PLAYER.subject, creatorName: DELETED_PLAYER.name, version: version + 1 };
    return this.repository.replace(forgotten, version);
  }

  /** The same. */
  private async forgetAdministratorOf(tournamentId: string, subject: string): Promise<boolean> {
    const tournament = await this.repository.find(tournamentId, true);
    const administrator = tournament && administratorFor(tournament, subject);
    if (administrator === undefined) {
      // It was deleted just as they accepted, so the note of it was left behind.
      await this.repository.forgetAdministration(tournamentId, subject);
      return true;
    }
    const { version, administrators } = tournament!;
    const forgotten = { ...tournament!, administrators: administrators!.filter((other) => other !== administrator), version: version + 1 };
    return this.repository.removeAdministrator(forgotten, version, subject);
  }

  /** The same. Anyone waiting moves up if it leaves a place free. */
  private async forgetRegistrantOf(tournamentId: string, subject: string): Promise<boolean> {
    const tournament = await this.repository.find(tournamentId, true);
    const registration = tournament && registrationFor(tournament, subject);
    if (registration === undefined) {
      // It has been drawn or deleted since, which leaves the note behind.
      await this.repository.forgetRegistration(tournamentId, subject);
      return true;
    }
    const forgotten = forgetRegistrant(tournament as UndrawnTournament, registration);
    const isSaved = await this.repository.removeRegistration(afterRegistering(forgotten), tournament!.version, subject);
    if (isSaved) await this.notifier.changed(tournament!, forgotten, subject);
    return isSaved;
  }

  /** Stores a change as the next version, if no other change got there first. */
  private async save(
    before: StoredTournament,
    changed: StoredTournament,
    subject: string,
    discarded?: DiscardedScores,
  ): Promise<TournamentView> {
    const view = await this.trySave(before, changed, subject, discarded);
    if (view === undefined) throw conflict(`Tournament ${before.tournamentId} changed while this change was made`);
    return view;
  }

  /** The same. Undefined if another change did. */
  private async trySave(
    before: StoredTournament,
    changed: StoredTournament,
    subject: string,
    discarded?: DiscardedScores,
  ): Promise<TournamentView | undefined> {
    const tournament = nextVersion(changed);
    return (await this.repository.replace(tournament, before.version, discarded)) ? this.view(tournament, subject) : undefined;
  }
}

/** What a tournament's groups are before its draw, and the scoring that goes with them. */
function undrawnGroups({ startingScore, ...settings }: GroupStageRequest): Pick<StoredTournament, 'groupStage' | 'scoring'> {
  const { groupCount: boardCount } = settings;
  return {
    groupStage: undrawnStage(settings),
    scoring: { startingScore, boardCount, schedule: {}, held: [], scored: [], corrected: [], liveViewing: true },
  };
}

/**
 * The groups asked for, by someone who was shown those there'd be for the players confirmed now: if they left those as they
 * were, what the director chose before is kept, for when more are (spec: tournament-registration, D15).
 */
function withChoice({ groupStage, players }: UndrawnTournament, request: GroupStageRequest): GroupStageRequest {
  const { groupCount, advancing } = planFor(players.length, groupStage!);
  if (request.groupCount === groupCount && request.advancing === advancing) {
    return { ...request, groupCount: groupStage!.groupCount, advancing: groupStage!.advancing };
  }
  if (!fits(players.length, request) && !fits(request.maxPlayers, request)) throw badRequest(DOES_NOT_FIT.message);
  return request;
}

/** A tournament with a new maximum, which can't be below the places taken (D13), or with fewer places than players. */
export function requireRoom(before: UndrawnTournament, changed: UndrawnTournament): UndrawnTournament {
  const maxPlayers = maxPlayersOf(changed);
  if (maxPlayers < changed.players.length || (maxPlayers < maxPlayersOf(before) && maxPlayers < placesTaken(changed))) {
    throw badRequest(`Tournament ${before.tournamentId} has more players than ${maxPlayers}`);
  }
  return changed;
}

export function requireUndrawn(tournament: StoredTournament): UndrawnTournament {
  if (!isUndrawn(tournament)) throw badRequest(`The draw for tournament ${tournament.tournamentId} has been made`);
  return tournament;
}

/** The next version after someone registers or withdraws, which makes no director's change stale (D34). */
export function afterRegistering(changed: UndrawnTournament): UndrawnTournament {
  return { ...changed, sameSince: changed.sameSince ?? changed.version, version: changed.version + 1 };
}

/** The tournament, or a 404. `consistent` for a change (see TournamentRepository.find). */
export async function loadTournament(
  repository: Pick<TournamentRepository, 'find'>,
  tournamentId: string,
  consistent = false,
): Promise<StoredTournament> {
  // Not a UUID can't be a tournament: answered without a read.
  const tournament = TournamentIdSchema.safeParse(tournamentId).success
    ? await repository.find(tournamentId, consistent)
    : undefined;
  if (tournament === undefined) {
    throw notFound(`No tournament ${tournamentId}`);
  }
  return tournament;
}

/** The tournament as the caller sees it, reading its boards only if they'd show: to who runs it, or for a live match's legs. */
export async function viewFor(
  repository: Pick<TournamentRepository, 'boards'>,
  tournament: StoredTournament,
  subject: string,
): Promise<TournamentView> {
  const { scoring, tournamentId } = tournament;
  const showsBoards =
    scoring !== undefined && (runs(tournament, subject) || Object.values(scoring.schedule).some((entry) => entry.state === 'live'));
  return toView(tournament, subject, showsBoards ? await repository.boards(tournamentId) : undefined);
}

/** Makes a change that isn't based on anything the caller saw, again if someone else's got in first (undefined). */
export async function untilSaved<T>(what: string, attempt: () => Promise<T | undefined>): Promise<T> {
  for (let i = 0; i < SAVE_ATTEMPTS; i++) {
    const saved = await attempt();
    if (saved !== undefined) return saved;
  }
  throw conflict(`${what} kept changing`);
}

/** For everything but its administrators and its deletion (spec: group-tournaments, D51). */
export function requireAdministrator(tournament: StoredTournament, subject: string): void {
  if (!runs(tournament, subject)) {
    throw forbidden(`Caller does not run tournament ${tournament.tournamentId}`);
  }
}

export function requireCreator(tournament: StoredTournament, subject: string): void {
  if (tournament.creatorSubject !== subject) {
    throw forbidden(`Caller did not create tournament ${tournament.tournamentId}`);
  }
}

export function requireScoring(tournament: StoredTournament): Scoring {
  if (tournament.scoring === undefined) {
    throw badRequest(`Tournament ${tournament.tournamentId} isn't scored on boards`);
  }
  return tournament.scoring;
}

/** A tournament anyone may see, as it is now; or the 404 that requirePublic gives, whatever the ID. */
export async function loadPublicTournament(repository: Pick<TournamentRepository, 'find'>, tournamentId: string): Promise<GroupTournament> {
  const isId = TournamentIdSchema.safeParse(tournamentId).success;
  return requirePublic(tournamentId, isId ? await repository.find(tournamentId, true) : undefined);
}

function requireGroups(tournament: StoredTournament): GroupTournament {
  if (!hasGroups(tournament)) throw badRequest(`Tournament ${tournament.tournamentId} has no groups`);
  return tournament;
}

/** A match number or line from the path: a whole number below `count`, so none before the draw. */
export function parseIndex(value: string, count: number, what: string): number {
  const parsed = IndexSchema.safeParse(value);
  if (!parsed.success || parsed.data >= count) {
    throw badRequest(`No ${what} ${value}`);
  }
  return parsed.data;
}

/** A tournament after a change: its status, champion and schedule brought up to date, at the next version. */
export function nextVersion(changed: StoredTournament): StoredTournament {
  const current = hasGroups(changed) ? refreshGroups(changed) : scheduled(changed);
  const { status, champion } = outcomeOf(current);
  const { champion: _champion, sameSince: _sameSince, ...rest } = current;
  return {
    ...rest,
    status,
    ...(champion !== null && { champion }),
    version: changed.version + 1,
  };
}

function scheduled(changed: StoredTournament): StoredTournament {
  return changed.scoring === undefined ? changed : { ...changed, scoring: reschedule(knockoutOf(changed), changed.scoring) };
}

const latestFirst = (from: string | undefined): ListRange => ({ order: 'latestFirst', from, limit: PAGE_SIZE + 1 });
const soonestFirst = (from: string): ListRange => ({ order: 'soonestFirst', from, limit: PAGE_SIZE + 1 });

/** The earlier in the list's order, as text, of its own bound and where the page starts, if it does. */
const earlier = (bound: string, from = bound) => [bound, from].sort()[0]!;
/** The later of the two. */
const later = (bound: string, from = bound) => [bound, from].sort()[1]!;

/** A page from at least one more than a page's worth, so the last page has no cursor. */
function page(found: TournamentSummary[]): TournamentPage {
  const tournaments = found.slice(0, PAGE_SIZE);
  return {
    tournaments,
    nextCursor: found.length > PAGE_SIZE ? encodeCursor(tournaments[PAGE_SIZE - 1]!) : null,
  };
}
