import { z } from 'zod';
import { logger } from './config';

/*
 * Cricket against the bot (spec: cricket): close 20 to 15 and the bull before the bot does. A target is closed at 3
 * marks; marks past that score its number (25 for the bull) while the other player hasn't closed it. The first to have
 * closed all seven, level or ahead on points, wins. The game, bot and all, runs in the browser, which sends it here once
 * it's finished. This service checks it and publishes it to the round-the-board-complete queue; match-completion-service
 * works out the result and keeps it in the player's history (match-completion-service/src/cricket.ts, with the same
 * rules: the publisher's contract test checks they agree).
 */

const TARGETS = [20, 19, 18, 17, 16, 15, 25] as const;
const MARKS_TO_CLOSE = 3;
const DARTS_PER_VISIT = 3;
/** 50 rounds each, at most (D16). */
export const MAX_VISITS = 100;
export const MAX_BOT_LEVEL = 6;
const MISS = 'M';
/**
 * Every dart but a miss ("M"), with the target it hits and its marks: a single, double or treble of 15 to 20, or the
 * outer bull ("S25") or bullseye ("D25").
 */
const HITS = new Map<string, { target: number; marks: number }>(
  TARGETS.flatMap((target) =>
    (['S', 'D', 'T'] as const)
      .slice(0, target === 25 ? 2 : 3)
      .map((kind, index): [string, { target: number; marks: number }] => [`${kind}${target}`, { target, marks: index + 1 }]),
  ),
);

/**
 * Whether these visits are a finished game: the two sides taking turns, three darts a visit but the last, and ending at
 * the dart that wins it (D16). Who threw first doesn't matter here: a game is finished whichever side wins it. The server
 * doesn't re-run the bot: it's practice, with nothing to gain.
 */
export function isFinishedGame(visits: string[][]): boolean {
  const sides = [0, 1].map(() => ({ marks: new Map<number, number>(TARGETS.map((target) => [target, 0])), points: 0 }));
  if (visits.length > MAX_VISITS) return false;
  for (const [index, visit] of visits.entries()) {
    const me = sides[index % 2]!;
    const them = sides[1 - (index % 2)]!;
    const last = index === visits.length - 1;
    if (visit.length > DARTS_PER_VISIT || (!last && visit.length < DARTS_PER_VISIT)) return false;
    for (const [dartIndex, dart] of visit.entries()) {
      const hit = HITS.get(dart);
      if (hit === undefined) {
        if (dart === MISS) continue;
        return false;
      }
      const had = me.marks.get(hit.target)!;
      const closing = Math.min(hit.marks, MARKS_TO_CLOSE - had);
      me.marks.set(hit.target, had + closing);
      if (them.marks.get(hit.target)! < MARKS_TO_CLOSE) me.points += (hit.marks - closing) * hit.target;
      const won = TARGETS.every((target) => me.marks.get(target)! >= MARKS_TO_CLOSE) && me.points >= them.points;
      if (won) return last && dartIndex === visit.length - 1;
    }
  }
  return false;
}

/** POST /practice/cricket. Unknown keys are dropped: the player is always the caller, and the result is worked out. */
export const CricketRequestSchema = z
  .object({
    /** Made by the browser when the game starts, so a resend of the same game is stored once. */
    gameId: z.uuid(),
    botLevel: z.int().min(1).max(MAX_BOT_LEVEL),
    firstThrower: z.enum(['player', 'bot']),
    /** Each visit, in order, the player's and the bot's taking turns: "T20", "S25", "M" and so on. */
    visits: z.array(z.array(z.string()).min(1).max(DARTS_PER_VISIT)).min(1).max(MAX_VISITS),
  })
  .refine(({ visits }) => isFinishedGame(visits), 'must be a finished game');

export type CricketRequest = z.infer<typeof CricketRequestSchema>;

/** The message match-completion-service reads. `game` tells it from the others on the same queue (D18). */
export interface CricketMessage extends CricketRequest {
  game: 'cricket';
  idpSubject: string;
}

export interface CricketPublisher {
  publishCricketComplete(message: CricketMessage): Promise<void>;
}

export class CricketService {
  constructor(private readonly publisher: CricketPublisher) {}

  /** Publishes the caller's finished game. Nothing is stored here: the game was played in the browser. */
  async complete(subject: string, request: CricketRequest): Promise<void> {
    await this.publisher.publishCricketComplete({
      game: 'cricket',
      idpSubject: subject,
      gameId: request.gameId,
      botLevel: request.botLevel,
      firstThrower: request.firstThrower,
      visits: request.visits,
    });
    logger.info(`Cricket game ${request.gameId} completed`, { gameId: request.gameId, botLevel: request.botLevel });
  }
}
