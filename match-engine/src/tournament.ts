import { z } from 'zod';
import { logger } from './config';
import { badRequest, conflict, forbidden, notFound } from './http';
import {
  type Format,
  type Result,
  type StoredTournament,
  type TournamentView,
  bestOfForRound,
  bracketMatches,
  canChangeResult,
  isValidResult,
  locate,
  outcome,
  roundCount,
  toView,
} from './tournament-bracket';
import { MAX_PLAYERS, MIN_PLAYERS, type Rng, makeDraw } from './tournament-draw';
import { PRINTABLE, type Venue, VenueNameSchema, normaliseKey } from './venue';

/*
 * Knockout tournaments (spec: tournaments). Any signed-in player can read any tournament; only its creator can change
 * it. The draw is made here, never in the browser, so it's the server's random draw (D5). Each tournament is one item,
 * changed by replacing it on condition that its version is the one the change was made from (D12).
 */

export const NAME_MAX_LENGTH = 24;
export const TOURNAMENT_NAME_MAX_LENGTH = 40;
/** Tournaments in a page of a list. */
export const PAGE_SIZE = 30;
/**
 * A search reads the index this many items a page (about 200 bytes each, so about 13 read units a page), and stops
 * after SEARCH_MAX_PAGES pages - 5,000 tournaments - handing back a cursor (D27). Small pages keep each read under
 * the index's throughput cap (infra/lib/data-stack.ts).
 */
export const SEARCH_PAGE_ITEMS = 500;
export const SEARCH_MAX_PAGES = 10;
export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 40;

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

/** POST /tournaments. The creator is always the caller, never the body. */
export const CreateTournamentRequestSchema = z.object({
  /** Made by the browser, so a resent create makes one tournament (D9). */
  tournamentId: z.uuid(),
  name: TournamentNameSchema,
  venueName: VenueNameSchema,
  format: FormatSchema,
  players: z
    .array(PlayerNameSchema)
    .min(MIN_PLAYERS)
    .max(MAX_PLAYERS)
    .refine(allDifferent, { message: 'Player names must all be different' }),
});

export type CreateTournamentRequest = z.infer<typeof CreateTournamentRequestSchema>;

const VersionSchema = z.number().int().min(1);

/** PUT /tournaments/{tournamentId}/matches/{matchIndex}: a result, or null to clear one. */
export const RecordResultRequestSchema = z.object({ result: ResultSchema.nullable(), expectedVersion: VersionSchema });

export type RecordResultRequest = z.infer<typeof RecordResultRequestSchema>;

/** PUT /tournaments/{tournamentId}/players/{line}. */
export const RenamePlayerRequestSchema = z.object({ name: PlayerNameSchema, expectedVersion: VersionSchema });

export type RenamePlayerRequest = z.infer<typeof RenamePlayerRequestSchema>;

/** A stored item, checked when it's read: a corrupt item fails loudly rather than drawing a wrong bracket. */
export const StoredTournamentSchema = z.object({
  tournamentId: z.string(),
  feed: z.literal('ALL'),
  creatorSubject: z.string(),
  creatorName: z.string(),
  name: z.string(),
  nameKey: z.string(),
  venueKey: z.string(),
  venueName: z.string(),
  createdAt: z.string(),
  format: FormatSchema,
  lines: z.array(z.string().nullable()),
  results: z.array(ResultSchema.nullable()),
  playerCount: z.number().int(),
  status: z.enum(['inProgress', 'complete']),
  champion: z.string().optional(),
  version: z.number().int(),
}) satisfies z.ZodType<StoredTournament>;

/** A tournament in a list: what the indexes project (D8). */
export interface TournamentSummary {
  tournamentId: string;
  name: string;
  venueKey: string;
  venueName: string;
  creatorName: string;
  createdAt: string;
  playerCount: number;
  status: 'inProgress' | 'complete';
  champion: string | null;
}

const SummarySchema = z.object({
  tournamentId: z.string(),
  name: z.string(),
  venueKey: z.string(),
  venueName: z.string(),
  creatorName: z.string(),
  createdAt: z.string(),
  playerCount: z.number().int(),
  status: z.enum(['inProgress', 'complete']),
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
    createdAt: fields.createdAt,
    playerCount: fields.playerCount,
    status: fields.status,
    champion: fields.champion ?? null,
  });
}

/** Where a page of a list ends: the index's sort key and the table's key of its last tournament. */
export interface TournamentKey {
  createdAt: string;
  tournamentId: string;
}

/** A page of search results, and where to carry on from if the search stopped early. */
export interface SearchPage {
  tournaments: TournamentSummary[];
  next: TournamentKey | undefined;
}

export interface TournamentRepository {
  /** Stores a new tournament and counts it at its venue, adding the venue if it's new. False if the ID is taken. */
  create(tournament: StoredTournament): Promise<boolean>;
  find(tournamentId: string): Promise<StoredTournament | undefined>;
  /** Replaces a tournament if its stored version is still `expectedVersion`. False if it isn't (or it's gone). */
  replace(tournament: StoredTournament, expectedVersion: number): Promise<boolean>;
  /** Deletes a tournament and takes it off its venue's count. */
  delete(tournament: StoredTournament): Promise<void>;
  /** Every tournament newest first, after `after` if given: at most `limit`. */
  list(after: TournamentKey | undefined, limit: number): Promise<TournamentSummary[]>;
  /** A venue's tournaments newest first, after `after` if given: at most `limit`. */
  listByVenue(venueKey: string, after: TournamentKey | undefined, limit: number): Promise<TournamentSummary[]>;
  /**
   * Tournaments whose nameKey contains `query`, newest first, after `after` if given: at most `limit`, reading at most
   * `maxPages` pages of the index. `next` is where to carry on, when there may be more.
   */
  search(query: string, after: TournamentKey | undefined, limit: number, maxPages: number): Promise<SearchPage>;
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

const CursorSchema = z.object({ createdAt: z.string().min(1), tournamentId: z.string().min(1) });

export function encodeCursor(key: TournamentKey): string {
  return Buffer.from(JSON.stringify({ createdAt: key.createdAt, tournamentId: key.tournamentId })).toString('base64url');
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
const IndexSchema = z.string().regex(/^(0|[1-9]\d{0,3})$/).transform(Number);

export class TournamentService {
  constructor(
    private readonly repository: TournamentRepository,
    private readonly rng: Rng,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /**
   * Makes the draw and stores the tournament. A resend of the same create returns the tournament it made, rather than
   * a second draw. The venue's first spelling is kept: a tournament at "the crown" goes under "The Crown".
   */
  async create(subject: string, creatorName: string, request: CreateTournamentRequest): Promise<TournamentView> {
    const venueKey = normaliseKey(request.venueName);
    const venue = await this.repository.findVenue(venueKey);
    const lines = makeDraw(request.players, this.rng);
    const tournament: StoredTournament = {
      tournamentId: request.tournamentId,
      feed: 'ALL',
      creatorSubject: subject,
      creatorName,
      name: request.name,
      nameKey: normaliseKey(request.name),
      venueKey,
      venueName: venue?.displayName ?? request.venueName,
      createdAt: this.clock().toISOString(),
      format: request.format,
      lines,
      results: Array(lines.length - 1).fill(null),
      playerCount: request.players.length,
      status: 'inProgress',
      version: 1,
    };
    if (await this.repository.create(tournament)) {
      logger.info(`Tournament ${tournament.tournamentId} created`, { tournamentId: tournament.tournamentId });
      return toView(tournament, subject);
    }
    const stored = await this.repository.find(request.tournamentId);
    if (stored?.creatorSubject !== subject) {
      throw conflict(`Tournament ${request.tournamentId} already exists`);
    }
    return toView(stored, subject);
  }

  /** Any signed-in caller may read any tournament (D10). */
  async find(tournamentId: string, subject: string): Promise<TournamentView> {
    return toView(await this.load(tournamentId), subject);
  }

  /** Enters, changes (D12, D13, D29) or, with a null result, clears a match's result. The creator only. */
  async recordResult(
    tournamentId: string,
    matchIndex: string,
    subject: string,
    request: RecordResultRequest,
  ): Promise<TournamentView> {
    const tournament = await this.loadToChange(tournamentId, subject, request.expectedVersion);
    const size = tournament.lines.length;
    const index = this.index(matchIndex, size - 1, 'match');
    const matches = bracketMatches(tournament.lines, tournament.results);
    if (!canChangeResult(matches, index) || (request.result === null && matches[index]!.state !== 'played')) {
      throw badRequest(`Match ${index} of tournament ${tournamentId} can't be changed now`);
    }
    if (request.result !== null) {
      const bestOf = bestOfForRound(tournament.format, locate(index, size).round, roundCount(size));
      if (!isValidResult(request.result, bestOf)) {
        throw badRequest(`Not a possible result in a best of ${bestOf}`);
      }
    }
    const results = tournament.results.with(index, request.result);
    return this.save(tournament, { ...tournament, results }, subject);
  }

  /** Corrects a player's name (D28): any player's line, at any time. The creator only. */
  async renamePlayer(
    tournamentId: string,
    line: string,
    subject: string,
    request: RenamePlayerRequest,
  ): Promise<TournamentView> {
    const tournament = await this.loadToChange(tournamentId, subject, request.expectedVersion);
    const lineIndex = this.index(line, tournament.lines.length, 'line');
    if (tournament.lines[lineIndex] === null) {
      throw badRequest(`Line ${lineIndex} of tournament ${tournamentId} is a bye`);
    }
    const lines = tournament.lines.with(lineIndex, request.name);
    if (!allDifferent(lines.filter((name) => name !== null))) {
      throw badRequest(`Another player in tournament ${tournamentId} has that name`);
    }
    return this.save(tournament, { ...tournament, lines }, subject);
  }

  /** The creator only. */
  async delete(tournamentId: string, subject: string): Promise<void> {
    const tournament = await this.load(tournamentId);
    this.requireCreator(tournament, subject);
    await this.repository.delete(tournament);
    logger.info(`Tournament ${tournamentId} deleted`, { tournamentId });
  }

  /** Every tournament, newest first (D26). */
  async list(cursor: string | undefined): Promise<TournamentPage> {
    const after = cursor === undefined ? undefined : decodeCursor(cursor);
    return page(await this.repository.list(after, PAGE_SIZE + 1));
  }

  /** One venue's tournaments, newest first. An unknown venue has none. */
  async listByVenue(venueKey: string, cursor: string | undefined): Promise<TournamentPage> {
    const after = cursor === undefined ? undefined : decodeCursor(cursor);
    return page(await this.repository.listByVenue(venueKey, after, PAGE_SIZE + 1));
  }

  /** Tournaments whose name contains the query, normalised as names are (D27). */
  async search(query: string, cursor: string | undefined): Promise<TournamentPage> {
    const trimmed = query.trim();
    const key = normaliseKey(trimmed);
    if (trimmed.length < SEARCH_MIN_LENGTH || trimmed.length > SEARCH_MAX_LENGTH || key === '') {
      throw badRequest(`Unusable search: ${query}`);
    }
    const after = cursor === undefined ? undefined : decodeCursor(cursor);
    const found = await this.repository.search(key, after, PAGE_SIZE, SEARCH_MAX_PAGES);
    return { tournaments: found.tournaments, nextCursor: found.next === undefined ? null : encodeCursor(found.next) };
  }

  venues(): Promise<Venue[]> {
    return this.repository.venues();
  }

  private async load(tournamentId: string): Promise<StoredTournament> {
    // Not a UUID can't be a tournament: answered without a read.
    const tournament = TournamentIdSchema.safeParse(tournamentId).success
      ? await this.repository.find(tournamentId)
      : undefined;
    if (tournament === undefined) {
      throw notFound(`No tournament ${tournamentId}`);
    }
    return tournament;
  }

  private async loadToChange(tournamentId: string, subject: string, expectedVersion: number): Promise<StoredTournament> {
    const tournament = await this.load(tournamentId);
    this.requireCreator(tournament, subject);
    if (tournament.version !== expectedVersion) {
      throw conflict(`Tournament ${tournamentId} is at version ${tournament.version}, not ${expectedVersion}`);
    }
    return tournament;
  }

  private requireCreator(tournament: StoredTournament, subject: string): void {
    if (tournament.creatorSubject !== subject) {
      throw forbidden(`Caller did not create tournament ${tournament.tournamentId}`);
    }
  }

  /** A match number or line from the path: a whole number below `count`. */
  private index(value: string, count: number, what: string): number {
    const parsed = IndexSchema.safeParse(value);
    if (!parsed.success || parsed.data >= count) {
      throw badRequest(`No ${what} ${value}`);
    }
    return parsed.data;
  }

  /** Stores a change with its status, champion and next version, if no other change got there first. */
  private async save(before: StoredTournament, changed: StoredTournament, subject: string): Promise<TournamentView> {
    const { status, champion } = outcome(bracketMatches(changed.lines, changed.results));
    const { champion: _, ...rest } = changed;
    const tournament: StoredTournament = {
      ...rest,
      status,
      ...(champion !== null && { champion }),
      version: before.version + 1,
    };
    if (!(await this.repository.replace(tournament, before.version))) {
      throw conflict(`Tournament ${before.tournamentId} changed while this change was made`);
    }
    return toView(tournament, subject);
  }
}

/** A page from one more than a page's worth, so the last page has no cursor. */
function page(found: TournamentSummary[]): TournamentPage {
  const tournaments = found.slice(0, PAGE_SIZE);
  return {
    tournaments,
    nextCursor: found.length > PAGE_SIZE ? encodeCursor(tournaments[PAGE_SIZE - 1]!) : null,
  };
}
