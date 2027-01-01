import { z } from "@/lib/zod";
import { MatchSchema } from "@/lib/match-storage";
import type {
  LifetimeStats,
  MatchData,
  MatchHistoryDetail,
  MatchHistoryPage,
  PlayerProfile,
  Bobs27HistoryPage,
  CricketHistoryPage,
  Finish121HistoryPage,
  RoundTheBoardHistoryPage,
} from "@/lib/types";
import { threeDartAverage } from "@/lib/visit";

/*
 * Reading match-engine's responses. Each schema lists exactly the fields the UI uses, with no defaults: a field the
 * server stops sending (or renames) fails here, rather than showing as undefined or NaN. Extra fields are ignored.
 * match-responses.contract.test.ts runs match-engine's own handler and reads its real responses with these.
 */

/** GET /match/restore/{matchId}. Throws if the body isn't a match. */
export function readMatch(json: unknown): MatchData {
  return MatchSchema.parse(json) as MatchData;
}

/** A new user has no location, and may have no name or email, until they edit their profile: the server sends null. */
const ProfileSchema = z.object({
  idpSubject: z.string().min(1),
  name: z.string().nullable(),
  email: z.string().nullable(),
  location: z.string().nullable(),
  // On unless turned off. Missing from a server that's a version behind.
  tournamentEmails: z.boolean().default(true),
});

/**
 * GET or PUT /user/me: the fields of the user the UI keeps. Throws if the body isn't a user. Null name, email and
 * location pass through as null, as they always have; PlayerProfile's types don't say so yet.
 */
export function readProfile(json: unknown): PlayerProfile {
  const { idpSubject, name, email, location, tournamentEmails } = ProfileSchema.parse(json);
  return { idpSubject, name, email, location, tournamentEmails } as PlayerProfile;
}

const LifetimeStatsSchema = z.object({
  gamesPlayed: z.number(),
  gamesWon: z.number(),
  highestCheckout: z.number(),
  bestLeg: z.number(),
  oneHundredPlusScores: z.number(),
  oneHundredFortyPlusScores: z.number(),
  oneHundredEightyScores: z.number(),
  numberOfDartsThrown: z.number(),
  totalScore: z.number(),
  firstNineScore: z.number(),
  firstNineDartsThrown: z.number(),
  // Sent by match-engine since the checkout %; 0 from one before it.
  dartsAtDouble: z.number().default(0),
  doublesHit: z.number().default(0),
});

/** GET /user/me/lifetimeStats, with the win percentage and three-dart and first 9 averages worked out. Throws if it isn't stats. */
export function readLifetimeStats(json: unknown): LifetimeStats {
  const stats = LifetimeStatsSchema.parse(json);
  return {
    ...stats,
    winPercentage: stats.gamesPlayed > 0 ? (stats.gamesWon / stats.gamesPlayed) * 100 : 0,
    lifetimeAverage: threeDartAverage(stats.totalScore, stats.numberOfDartsThrown),
    firstNineAverage: threeDartAverage(stats.firstNineScore, stats.firstNineDartsThrown),
  };
}

const HistoryPlayerSchema = z.object({
  name: z.string().nullable(),
  location: z.string().nullable(),
  legsWon: z.number(),
  highestCheckout: z.number(),
  bestLeg: z.number(),
  oneHundredAndEightyCount: z.number(),
  oneHundredAndFortyCount: z.number(),
  oneHundredCount: z.number(),
  totalMatchScore: z.number(),
  totalMatchDartsThrown: z.number(),
  firstNineScore: z.number(),
  firstNineDartsThrown: z.number(),
});

const MatchHistoryEntrySchema = z.object({
  matchId: z.string().min(1),
  completedAt: z.string().min(1),
  initialStartingScore: z.number(),
  totalLegs: z.number(),
  won: z.boolean(),
  opponentIsBot: z.boolean(),
  player: HistoryPlayerSchema,
  opponent: HistoryPlayerSchema,
});

const LegSideSchema = z.enum(["initiator", "challenged"]);

const MatchHistoryDetailSchema = MatchHistoryEntrySchema.extend({
  legs: z.array(
    z.object({
      starter: LegSideSchema,
      winner: LegSideSchema,
      checkoutDarts: z.number(),
      initiator: z.array(z.number()),
      challenged: z.array(z.number()),
      // Absent from legs played before the checkout %.
      dartsAtDouble: z.object({ initiator: z.number(), challenged: z.number() }).optional(),
    }),
  ),
});

/** GET /user/me/matches: a page of the history, newest first. Throws if it isn't one. */
export function readMatchHistoryPage(json: unknown): MatchHistoryPage {
  return z.object({ matches: z.array(MatchHistoryEntrySchema), nextCursor: z.string().nullable() }).parse(json);
}

/** GET /user/me/matches/{matchId}: a match from the history, with its legs. Throws if it isn't one. */
export function readMatchHistoryDetail(json: unknown): MatchHistoryDetail {
  return MatchHistoryDetailSchema.parse(json);
}

const RoundTheBoardHistoryEntrySchema = z.object({
  gameId: z.string().min(1),
  completedAt: z.string().min(1),
  totalDarts: z.number(),
  dartsPerDouble: z.array(z.number()).length(20),
});

/** GET /practice/roundTheBoard/history: a page of Round the Board games, newest first. Throws if it isn't one. */
export function readRoundTheBoardHistoryPage(json: unknown): RoundTheBoardHistoryPage {
  return z
    .object({
      games: z.array(RoundTheBoardHistoryEntrySchema),
      nextCursor: z.string().nullable(),
      bestTotalDarts: z.number().nullable(),
    })
    .parse(json);
}

const Bobs27HistoryEntrySchema = z.object({
  gameId: z.string().min(1),
  completedAt: z.string().min(1),
  score: z.number(),
  hitsPerDouble: z.array(z.number()).min(1).max(21),
});

/** GET /practice/bobs27/history: a page of Bob's 27 games, newest first. Throws if it isn't one. */
export function readBobs27HistoryPage(json: unknown): Bobs27HistoryPage {
  return z
    .object({
      games: z.array(Bobs27HistoryEntrySchema),
      nextCursor: z.string().nullable(),
      bestScore: z.number().nullable(),
    })
    .parse(json);
}

const Finish121HistoryEntrySchema = z.object({
  gameId: z.string().min(1),
  completedAt: z.string().min(1),
  highestCheckout: z.number().nullable(),
  attemptsToHighest: z.number().nullable(),
  attempts: z.array(z.number()).min(1),
});

/** GET /practice/finish121/history: a page of 121 Finish games, newest first. Throws if it isn't one. */
export function readFinish121HistoryPage(json: unknown): Finish121HistoryPage {
  return z
    .object({
      games: z.array(Finish121HistoryEntrySchema),
      nextCursor: z.string().nullable(),
      best: z.object({ checkout: z.number(), attempts: z.number() }).nullable(),
    })
    .parse(json);
}

const CricketHistoryEntrySchema = z.object({
  gameId: z.string().min(1),
  completedAt: z.string().min(1),
  botLevel: z.number(),
  firstThrower: z.enum(["player", "bot"]),
  won: z.boolean(),
  darts: z.number(),
  marks: z.number(),
  points: z.number(),
  botPoints: z.number(),
  visits: z.array(z.array(z.string())).min(1),
});

/** GET /practice/cricket/history: a page of Cricket games, newest first. Throws if it isn't one. */
export function readCricketHistoryPage(json: unknown): CricketHistoryPage {
  return z
    .object({ games: z.array(CricketHistoryEntrySchema), nextCursor: z.string().nullable(), best: z.number().nullable() })
    .parse(json);
}
