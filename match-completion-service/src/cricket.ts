import type { PutCommandInput, UpdateCommandInput } from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { logger } from './config';
import { BEST_GAME_ID } from './round-the-board';

/*
 * Cricket against the bot (spec: cricket): close 20 to 15 and the bull before the bot does. A target is closed at 3
 * marks; marks past that score its number (25 for the bull) while the other player hasn't closed it. The first to have
 * closed all seven, level or ahead on points, wins. match-engine publishes each finished game to the
 * round-the-board-complete queue, beside the other practice games' (match-engine/src/cricket.ts); this replays it for
 * the result and keeps it in the player's Cricket history. The UI has the same rules (ui/src/lib/cricket.ts).
 */

const TARGETS = [20, 19, 18, 17, 16, 15, 25] as const;
const MARKS_TO_CLOSE = 3;
const DARTS_PER_VISIT = 3;
/** 50 rounds each, at most (D16). */
export const MAX_VISITS = 100;
export const MAX_BOT_LEVEL = 6;
/** "M", or a single, double or treble of 15 to 20, or the outer bull ("S25") or bullseye ("D25"). */
const DART = /^(?:M|[SDT](?:1[5-9]|20)|[SD]25)$/;
const MARKS: Record<string, number> = { S: 1, D: 2, T: 3 };

type Thrower = 'player' | 'bot';

interface Side {
  marks: Map<number, number>;
  points: number;
  /** The marks that counted, towards closing or for points: what MPR is made of. */
  counted: number;
  darts: number;
}

/** What a game's visits come to. `possible` is false if no game can go that way. */
export interface CricketResult {
  possible: boolean;
  winner: Thrower | null;
  player: { darts: number; marks: number; points: number };
  botPoints: number;
}

const newSide = (): Side => ({ marks: new Map(TARGETS.map((target) => [target, 0])), points: 0, counted: 0, darts: 0 });

const isClosed = (side: Side, target: number) => side.marks.get(target)! >= MARKS_TO_CLOSE;

function throwDart(me: Side, them: Side, dart: string): void {
  me.darts += 1;
  if (dart === 'M') return;
  const target = Number(dart.slice(1));
  const had = me.marks.get(target)!;
  const closing = Math.min(MARKS[dart[0]!]!, MARKS_TO_CLOSE - had);
  const scoring = isClosed(them, target) ? 0 : MARKS[dart[0]!]! - closing;
  me.marks.set(target, had + closing);
  me.points += scoring * target;
  me.counted += closing + scoring;
}

const hasWon = (me: Side, them: Side) => TARGETS.every((target) => isClosed(me, target)) && me.points >= them.points;

/** Replays the visits, the throwers taking turns from `firstThrower`: three darts a visit but the last, none after a win. */
export function readGame(firstThrower: Thrower, visits: string[][]): CricketResult {
  const sides: Record<Thrower, Side> = { player: newSide(), bot: newSide() };
  let winner: Thrower | null = null;
  let possible = visits.length <= MAX_VISITS;
  visits.forEach((visit, index) => {
    const thrower: Thrower = (index % 2 === 0) === (firstThrower === 'player') ? 'player' : 'bot';
    const other: Thrower = thrower === 'player' ? 'bot' : 'player';
    const short = visit.length < DARTS_PER_VISIT && index < visits.length - 1;
    if (short || visit.length === 0 || visit.length > DARTS_PER_VISIT) possible = false;
    for (const dart of visit) {
      if (winner !== null || !DART.test(dart)) possible = false;
      throwDart(sides[thrower], sides[other], dart);
      if (winner === null && hasWon(sides[thrower], sides[other])) winner = thrower;
    }
  });
  const { darts, counted, points } = sides.player;
  return { possible, winner, player: { darts, marks: counted, points }, botPoints: sides.bot.points };
}

/** Marks per round in hundredths, as the personal best is kept: an integer, compared exactly (D21). */
export const mprHundredths = ({ darts, marks }: { darts: number; marks: number }): number =>
  darts === 0 ? 0 : Math.round((marks / darts) * DARTS_PER_VISIT * 100);

/** What marks a Cricket message on the queue it shares (D18). */
export const CRICKET_GAME = 'cricket';

export function isCricketMessage(body: unknown): boolean {
  return z.object({ game: z.literal(CRICKET_GAME) }).safeParse(body).success;
}

/** The message match-engine publishes. One this can't read is retried and then dead-lettered, not stored wrongly. */
export const CricketMessageSchema = z
  .object({
    game: z.literal(CRICKET_GAME),
    idpSubject: z.string().min(1),
    gameId: z.uuid(),
    botLevel: z.int().min(1).max(MAX_BOT_LEVEL),
    firstThrower: z.enum(['player', 'bot']),
    /** Each visit, in order: three darts each, but the last can be shorter. */
    visits: z.array(z.array(z.string().regex(DART)).min(1).max(DARTS_PER_VISIT)).min(1).max(MAX_VISITS),
  })
  .refine(({ firstThrower, visits }) => {
    const { possible, winner } = readGame(firstThrower, visits);
    return possible && winner !== null;
  }, 'must be a finished game');

export type CricketMessage = z.infer<typeof CricketMessageSchema>;

/** One finished game in the cricket-history table, keyed by idpSubject and gameId (D20). */
export interface CricketItem {
  idpSubject: string;
  gameId: string;
  /** ISO-8601, UTC: the sort key of the table's byCompletedAt index. */
  completedAt: string;
  botLevel: number;
  firstThrower: Thrower;
  won: boolean;
  /** The player's darts, the marks of theirs that counted, and their points. */
  darts: number;
  marks: number;
  points: number;
  botPoints: number;
  visits: string[][];
  version: typeof ITEM_VERSION;
}

const ITEM_VERSION = 1;

/** The Cricket history table, write only. */
export interface CricketRepository {
  /** Stores the item unless the user already has this game. Returns false, changing nothing, if they had. */
  save(item: CricketItem): Promise<boolean>;
  /** Makes `mprHundredths` the user's personal best if it beats their best so far (D21). Returns whether it did. */
  recordBest(idpSubject: string, mprHundredths: number): Promise<boolean>;
}

export function toCricketItem(message: CricketMessage, completed: string): CricketItem {
  const { winner, player, botPoints } = readGame(message.firstThrower, message.visits);
  return {
    idpSubject: message.idpSubject,
    gameId: message.gameId,
    completedAt: completed,
    botLevel: message.botLevel,
    firstThrower: message.firstThrower,
    won: winner === 'player',
    darts: player.darts,
    marks: player.marks,
    points: player.points,
    botPoints,
    visits: message.visits,
    version: ITEM_VERSION,
  };
}

/** The put DynamoDbCricketRepository sends. Only if the item isn't there: a game can arrive again, and the first wins. */
export function putCricketInput(tableName: string, item: CricketItem): PutCommandInput {
  return {
    TableName: tableName,
    Item: item,
    ConditionExpression: 'attribute_not_exists(#gameId)',
    ExpressionAttributeNames: { '#gameId': 'gameId' },
  };
}

/**
 * The update DynamoDbCricketRepository sends for the personal best, the highest MPR won or lost, in an item of its own as
 * the other games' are. It only ever goes up, so it's safe to repeat, in any order.
 */
export function updateBestMprInput(tableName: string, idpSubject: string, mprHundredths: number): UpdateCommandInput {
  return {
    TableName: tableName,
    Key: { idpSubject, gameId: BEST_GAME_ID },
    UpdateExpression: 'SET #best = :best',
    ConditionExpression: 'attribute_not_exists(#best) OR #best < :best',
    ExpressionAttributeNames: { '#best': 'bestMprHundredths' },
    ExpressionAttributeValues: { ':best': mprHundredths },
  };
}

/**
 * Keeps the finished game in its player's history, then their personal best. Safe to repeat: the best is checked even
 * for a game already stored, so a retry after a failure between the two writes still records it.
 */
export async function persistCricket(message: CricketMessage, completed: string, repository: CricketRepository): Promise<void> {
  const item = toCricketItem(message, completed);
  const added = await repository.save(item);
  const mpr = mprHundredths(item);
  const detail = { gameId: item.gameId, subject: item.idpSubject, botLevel: item.botLevel, won: item.won, mprHundredths: mpr };
  logger.info(
    added
      ? `Cricket game ${item.gameId} added to the history of user ${item.idpSubject}`
      : `Cricket game ${item.gameId} already in the history of user ${item.idpSubject}; skipping`,
    // Only when added, so a retried message isn't counted twice.
    { event: added ? 'cricket_completed' : undefined, ...detail },
  );
  if (await repository.recordBest(item.idpSubject, mpr)) {
    logger.info(`Cricket game ${item.gameId} is a personal best for user ${item.idpSubject}`, {
      event: 'cricket_personal_best',
      ...detail,
    });
  }
}
