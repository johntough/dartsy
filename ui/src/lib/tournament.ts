import { z } from "@/lib/zod";
import { AdministratorSchema, InvitationSchema } from "@/lib/administrators";

/*
 * Knockout tournaments as tournament-service sends them (spec: tournaments, D11), read with schemas that list exactly the
 * fields the screens use: a field the server stops sending fails here, not as undefined on screen. The server works
 * out the bracket - who's in each match, who went through - so the UI only draws it, and never decides who's through
 * itself. match-responses.contract.test.ts reads tournament-service's real responses with these.
 */

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 512;
export const TOURNAMENT_NAME_MAX_LENGTH = 40;
/** What a scored tournament can start from, as in Play mode, and how many boards it can have. */
export const STARTING_SCORES = [301, 501, 801, 1001] as const;
export const MAX_BOARDS = 8;

export type Side = "top" | "bottom";

/** Legs each player won, or a walkover naming the player who goes through. */
export type Result = { top: number; bottom: number } | { walkover: Side };

/** Best of: one for every match, or one each for the last three rounds and one for the rest. */
export type Format =
  | { kind: "fixed"; bestOf: number }
  | { kind: "byRound"; earlierRounds: number; quarterFinal: number; semiFinal: number; final: number };

const SideSchema = z.enum(["top", "bottom"]);

const ResultSchema = z.union([
  z.object({ top: z.number(), bottom: z.number() }),
  z.object({ walkover: SideSchema }),
]);

const FormatSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("fixed"), bestOf: z.number() }),
  z.object({
    kind: z.literal("byRound"),
    earlierRounds: z.number(),
    quarterFinal: z.number(),
    semiFinal: z.number(),
    final: z.number(),
  }),
]);

/** upcoming until the draw is made; complete once the final has a result. lib/tournament-time.ts says which is live. */
const StatusSchema = z.enum(["upcoming", "inProgress", "complete"]);

/** Where a match without a result is: on a board, waiting or being played, or on hold. */
const ScheduleSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("waiting"), board: z.number() }),
  z.object({
    state: z.literal("live"),
    board: z.number(),
    /** Legs won so far. Absent for a moment as a match starts. */
    legs: z.object({ top: z.number(), bottom: z.number() }).optional(),
  }),
  z.object({ state: z.literal("held") }),
]);

/** Who marks a match of a tournament with groups (spec: group-tournaments, D38-D46). */
export const MarkerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("player"), seat: z.number(), name: z.string() }),
  z.object({ kind: z.literal("volunteer") }),
  /** On a board, with nobody free: the director finds a volunteer. */
  z.object({ kind: z.literal("needed") }),
  /** The loser of the later of the two matches of this round that lead to it: not known yet. */
  z.object({ kind: z.literal("loserOf"), round: z.string() }),
]);

export type Marker = z.infer<typeof MarkerSchema>;

const MatchSchema = z.object({
  index: z.number(),
  /** The player, or null: a bye in a `bye` match, not yet known in a `waiting` one. */
  top: z.string().nullable(),
  bottom: z.string().nullable(),
  result: ResultSchema.nullable(),
  winner: SideSchema.nullable(),
  /** `void`: a group match of a player since removed, which doesn't count. */
  state: z.enum(["bye", "waiting", "ready", "played", "void"]),
  // The rest is sent for a scored tournament only (tournament-board-scoring, D8).
  schedule: ScheduleSchema.nullable().default(null),
  /** Its result replaced one a board scored, so its stats are gone (D11). */
  corrected: z.boolean().default(false),
  /** Scored on a board, so it has stats (D6). */
  hasStats: z.boolean().default(false),
  /** Only in a tournament with groups. Null if there's nobody yet. */
  marker: MarkerSchema.nullable().optional(),
});

export type BracketMatch = z.infer<typeof MatchSchema>;

const RoundSchema = z.object({ name: z.string(), bestOf: z.number(), matches: z.array(MatchSchema) });

export type BracketRound = z.infer<typeof RoundSchema>;

const SeatSchema = z.object({ seat: z.number(), name: z.string() });

/** A player of a tournament with groups, by their place in the draw. */
export type Seat = z.infer<typeof SeatSchema>;

const GroupRowSchema = z.object({
  seat: z.number(),
  name: z.string(),
  position: z.number(),
  isShared: z.boolean(),
  won: z.number(),
  lost: z.number(),
  legDifference: z.number(),
  points: z.number(),
  /** 3-dart average over the matches a board scored. Null if there are none. */
  average: z.number().nullable(),
  /** Level with others but for nearest the bull. */
  isByBull: z.boolean(),
  /** In a place that goes through, as the table stands. */
  isThrough: z.boolean(),
});

export type GroupRow = z.infer<typeof GroupRowSchema>;

const GroupSchema = z.object({
  name: z.string(),
  table: z.array(GroupRowSchema),
  /** Removed since the draw. */
  removed: z.array(SeatSchema),
  /** In the order they're played. */
  matches: z.array(MatchSchema),
  /** Seats that need nearest the bull to separate them. */
  level: z.array(z.array(z.number())),
  /** Seats level after head to head that 3-dart averages separated, best first, once every match is played. */
  byAverage: z.array(z.array(z.number())).default([]),
  /** Those nearest the bull has separated, best first. Not sent to someone who isn't signed in, who can't change it. */
  bulls: z.array(z.array(z.number())).default([]),
  /** The matches played, in the order they finished. */
  finished: z.array(z.number()),
  /** What its board plays after the match it has. */
  next: z.number().nullable(),
});

export type Group = z.infer<typeof GroupSchema>;

/** A board as its organiser sees it. The times are null until a device is paired. */
const BoardSchema = z.object({
  board: z.number(),
  paired: z.boolean(),
  pairedAt: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
});

export type Board = z.infer<typeof BoardSchema>;

const RegistrantSchema = z.object({ registrationId: z.string(), name: z.string() });

/** Someone who registered, as whoever runs the tournament sees them. */
export type Registrant = z.infer<typeof RegistrantSchema>;

/** Where someone who registered is: a reserve with their place in that list, from 1 (spec: tournament-registration, R7). */
const OwnRegistrationSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("registered"), name: z.string() }),
  z.object({ state: z.literal("confirmed"), name: z.string() }),
  z.object({ state: z.literal("reserve"), name: z.string(), position: z.number(), of: z.number() }),
]);

export type OwnRegistration = z.infer<typeof OwnRegistrationSchema>;

/** Who's in a tournament before its draw, and how many can be (spec: tournament-registration). */
const RegistrationSchema = z.object({
  /** Whether players can register themselves. */
  isOpen: z.boolean(),
  maxPlayers: z.number(),
  /** Registered and confirmed. */
  placesTaken: z.number(),
  /** Those not confirmed yet, in the order they registered. */
  registered: z.array(z.string()),
  isReserveListFull: z.boolean(),
  /** The signed-in player's own, if they've registered. */
  yours: OwnRegistrationSchema.nullable(),
  /** For those who run it only. Someone confirmed who was added by hand has no registration. */
  lists: z
    .object({
      registered: z.array(RegistrantSchema),
      confirmed: z.array(z.object({ registrationId: z.string().nullable(), name: z.string() })),
      reserves: z.array(RegistrantSchema),
    })
    .nullable(),
});

export type Registration = z.infer<typeof RegistrationSchema>;

const TournamentSchema = z
  .object({
    tournamentId: z.string().min(1),
    name: z.string(),
    venueKey: z.string(),
    venueName: z.string(),
    creatorName: z.string(),
    isCreator: z.boolean(),
    /** Who runs it: null for anyone who doesn't, and so can't change it (spec: group-tournaments, D51, D57). */
    manage: z
      .object({
        administrators: z.array(AdministratorSchema),
        /** Null for anyone but the creator. */
        invitations: z.array(InvitationSchema).nullable(),
      })
      .nullable(),
    startsAt: z.string(),
    format: FormatSchema,
    /** Before the draw, everyone with a place: registered or confirmed. */
    playerCount: z.number(),
    status: StatusSchema,
    champion: z.string().nullable(),
    version: z.number(),
    /** Those confirmed before the draw, in the order they were. Empty once it's made. */
    players: z.array(z.string()),
    /** Null once it's drawn. */
    registration: RegistrationSchema.nullable(),
    /** Empty before the draw, and until the groups are decided if it has them. */
    rounds: z.array(RoundSchema),
    /** Only for a tournament with groups before its knockout (spec: group-tournaments). No groups before the draw. `maxPlayers` only matters before it, so it isn't public. */
    groupStage: z.object({ maxPlayers: z.number().optional(), groupCount: z.number(), advancing: z.number(), bestOf: z.number(), groups: z.array(GroupSchema) }).optional(),
    /** With groups only: whether anyone with the link can view it once it's drawn, without signing in (D30). */
    isPublic: z.boolean().optional(),
    /** Null for a draw-only tournament. `liveViewing`: its live matches can be watched (spec: tournament-live-viewing). */
    scoring: z.object({ startingScore: z.number(), boardCount: z.number(), liveViewing: z.boolean() }).nullable(),
    /** A scored tournament's, for those who run it only: the open boards, and a closed one still playing its last match. */
    boards: z.array(BoardSchema).optional(),
  })
  .refine(({ status, rounds, groupStage }) => (status === "upcoming") === (rounds.length === 0 && !groupStage?.groups.length), {
    message: "A tournament has rounds or groups once it's drawn, and none before",
  });

export type Tournament = z.infer<typeof TournamentSchema>;

const SummarySchema = z.object({
  tournamentId: z.string().min(1),
  name: z.string(),
  venueKey: z.string(),
  venueName: z.string(),
  creatorName: z.string(),
  startsAt: z.string(),
  playerCount: z.number(),
  status: StatusSchema,
  champion: z.string().nullable(),
});

export type TournamentSummary = z.infer<typeof SummarySchema>;

const PageSchema = z.object({ tournaments: z.array(SummarySchema), nextCursor: z.string().nullable() });

export type TournamentPage = z.infer<typeof PageSchema>;

const VenueSchema = z.object({
  venueKey: z.string().min(1),
  displayName: z.string(),
  tournamentCount: z.number(),
  lastTournamentAt: z.string(),
});

export type Venue = z.infer<typeof VenueSchema>;

/** A tournament, with its bracket once drawn: GET /tournaments/{id}, and what POST and PUT return. Throws if it isn't one. */
export function readTournament(json: unknown): Tournament {
  return TournamentSchema.parse(json);
}

/**
 * GET /public/tournaments/{id}: one with groups, drawn, as someone who isn't signed in sees it (spec: group-tournaments,
 * D31). It isn't told who runs it, nor what only matters before the draw. Throws if it isn't one.
 */
export function readPublicTournament(json: unknown): Tournament {
  const unsent = { venueKey: "", creatorName: "", isCreator: false, manage: null, format: { kind: "fixed", bestOf: 1 }, players: [], registration: null, isPublic: true };
  return TournamentSchema.parse({ ...z.looseObject({}).parse(json), ...unsent });
}

/** A new invitation's code, returned this once, and the tournament with it. Throws if it isn't one. */
export function readNewInvitation(json: unknown): { code: string; tournament: Tournament } {
  return z.object({ code: z.string(), tournament: TournamentSchema }).parse(json);
}

const InvitedToSchema = z.object({ tournamentId: z.string(), name: z.string(), isAdministrator: z.boolean() });

/** What an invitation is to, before it's accepted (spec: group-tournaments, D53). */
export type InvitedTo = z.infer<typeof InvitedToSchema>;

/** POST /tournament-invitations/check. Throws if it isn't an answer. */
export function readInvitedTo(json: unknown): InvitedTo {
  return InvitedToSchema.parse(json);
}

/** A page of tournaments, in the order to show them: GET /tournaments and GET /venues/{key}/tournaments. Throws if it isn't one. */
export function readTournamentPage(json: unknown): TournamentPage {
  return PageSchema.parse(json);
}

/** GET /tournament-registrations: where the signed-in player is in each tournament they've registered for. Throws if it isn't that. */
export function readOwnRegistrations(json: unknown): Map<string, OwnRegistration> {
  const own = z.object({ registrations: z.array(z.intersection(z.object({ tournamentId: z.string() }), OwnRegistrationSchema)) }).parse(json);
  return new Map(own.registrations.map((registration) => [registration.tournamentId, registration]));
}

/** GET /venues. Throws if it isn't a list of venues. */
export function readVenues(json: unknown): Venue[] {
  return z.object({ venues: z.array(VenueSchema) }).parse(json).venues;
}

/**
 * A format as the summary before the draw shows it (D29): one "Best of" for a fixed format; for one that varies, each
 * stage this many players will reach.
 */
export function formatLines(format: Format, playerCount: number): string[] {
  if (format.kind === "fixed") return [`Best of ${format.bestOf}`];
  return [
    ...(playerCount > 8 ? [`Earlier rounds: best of ${format.earlierRounds}`] : []),
    ...(playerCount > 4 ? [`Quarter-finals: best of ${format.quarterFinal}`] : []),
    `Semi-finals: best of ${format.semiFinal}`,
    `Final: best of ${format.final}`,
  ];
}

/** "1 player", "24 players". */
export const playersText = (count: number) => `${count} ${count === 1 ? "player" : "players"}`;

/** How a scored tournament is played: "501, scored on 4 boards". */
export function scoringText({ startingScore, boardCount }: Pick<NonNullable<Tournament["scoring"]>, "startingScore" | "boardCount">): string {
  return `${startingScore}, scored on ${boardCount} ${boardCount === 1 ? "board" : "boards"}`;
}

/** The legs it takes to win a best of: 4 for a best of 7. */
export function legsToWin(bestOf: number): number {
  return (bestOf + 1) / 2;
}

/** As match-engine checks it: one player on exactly the legs to win, the other below them. */
export function isValidScore(top: number, bottom: number, bestOf: number): boolean {
  const needed = legsToWin(bestOf);
  return Math.max(top, bottom) === needed && Math.min(top, bottom) < needed;
}

/** What a player's row shows in the score badge: legs, "W/O" for the walkover winner, "–" for the other player. */
export function scoreText(result: Result, side: Side): string {
  if ("walkover" in result) return result.walkover === side ? "W/O" : "–";
  return String(result[side]);
}

/** Where a tournament is shared: this site's tournament page, with its ID. */
export function tournamentPath(tournamentId: string): string {
  return `/tournament?id=${encodeURIComponent(tournamentId)}`;
}

/** The page of its winner, once it has one (spec: tournament-board-scoring, D34). */
export function winnerPath(tournamentId: string): string {
  return `${tournamentPath(tournamentId)}&view=winner`;
}

/** A match's stats, over the tournament's page they were opened from: its own, a group's or its winner's (D6). */
export const statsPath = (page: string, matchIndex: number) => `${page}&stats=${matchIndex}`;

/** Where who runs a tournament is shown (spec: group-tournaments, D52). */
export function administratorsPath(tournamentId: string): string {
  return `/tournament/administrators?id=${encodeURIComponent(tournamentId)}`;
}

/** Where its players are confirmed, added and removed before the draw (spec: tournament-registration, D16). */
export function playersPath(tournamentId: string): string {
  return `/tournament/players?id=${encodeURIComponent(tournamentId)}`;
}

/** An invitation's link (D52). The code is after the #, which a browser never sends to the site. */
export function invitationPath(code: string): string {
  return `/tournaments/join#${code}`;
}

/** Where a match of a tournament with live viewing is watched (spec: tournament-live-viewing, D13). */
export function watchPath(tournamentId: string, matchIndex: number): string {
  return `/tournament/watch?id=${encodeURIComponent(tournamentId)}&match=${matchIndex}`;
}

/**
 * The line in the draw a player was drawn on, to rename them (D28): the server addresses a player by line, and the
 * first round has every player, each name once; with groups, it's their seat. Null for a name that isn't in the draw.
 * Only once it's drawn.
 */
export function lineOf(tournament: Tournament, name: string): number | null {
  if (tournament.groupStage !== undefined) return seatsOf(tournament.groupStage.groups).find((player) => player.name === name)?.seat ?? null;
  for (const match of tournament.rounds[0]!.matches) {
    if (match.top === name) return 2 * match.index;
    if (match.bottom === name) return 2 * match.index + 1;
  }
  return null;
}

const seatsOf = (groups: readonly Group[]) => groups.flatMap(({ table, removed }) => [...table, ...removed]);

/** Everyone in the draw, once it's made. */
export function drawnPlayers({ groupStage, rounds }: Pick<Tournament, "groupStage" | "rounds">): string[] {
  if (groupStage !== undefined) return seatsOf(groupStage.groups).map(({ name }) => name);
  return (rounds[0]?.matches ?? []).flatMap((match) => [match.top, match.bottom]).filter((name) => name !== null);
}

/** A group of tournaments at one venue, in the order the list shows them. */
export interface VenueGroup {
  venueKey: string;
  venueName: string;
  tournaments: TournamentSummary[];
}

/**
 * Tournaments grouped by venue (D26): a group for each venue, in the order of its first tournament in the list, and
 * each group's tournaments in list order. So the venue of the next tournament heads Upcoming, and of the latest, Live
 * and Results.
 */
export function groupByVenue(tournaments: readonly TournamentSummary[]): VenueGroup[] {
  const groups = new Map<string, VenueGroup>();
  for (const tournament of tournaments) {
    const group = groups.get(tournament.venueKey);
    if (group === undefined) {
      groups.set(tournament.venueKey, {
        venueKey: tournament.venueKey,
        venueName: tournament.venueName,
        tournaments: [tournament],
      });
    } else {
      group.tournaments.push(tournament);
    }
  }
  return [...groups.values()];
}
