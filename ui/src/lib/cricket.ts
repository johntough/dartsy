/*
 * Cricket against the bot (spec: cricket): close 20 to 15 and the bull before the bot does. A target is closed at 3
 * marks; marks past that score its number (25 for the bull) while the other player hasn't closed it. The first to have
 * closed all seven, level or ahead on points, wins. Pure functions over the visits: the hook keeps the game, has the bot
 * throw its visits (lib/bot) and sends the game when it's finished. match-engine and match-completion-service have the
 * same rules, as the contract tests check.
 */

/** The targets, as the scoreboard shows them: 20 down to 15, then the bull. */
export const TARGETS = [20, 19, 18, 17, 16, 15, 25] as const;
export type CricketTarget = (typeof TARGETS)[number];

export type Thrower = "player" | "bot";

export const MARKS_TO_CLOSE = 3;
export const DARTS_PER_VISIT = 3;
/** Visits each, at most: a game that gets this far can only be undone or ended. */
export const MAX_ROUNDS = 50;
export const MIN_BOT_LEVEL = 1;
export const MAX_BOT_LEVEL = 6;

/** A dart that missed the cricket targets. */
export const MISS = "M";

/**
 * A dart: "M", or a single, double or treble of 15 to 20 ("S20", "D20", "T20"), or the outer bull ("S25") or the
 * bullseye ("D25").
 */
const DART = /^(?:M|[SDT](?:1[5-9]|20)|[SD]25)$/;

export const isDart = (dart: unknown): dart is string => typeof dart === "string" && DART.test(dart);

/** What a dart hit: a target and the marks it made there. Null for a miss. */
export interface Hit {
  target: CricketTarget;
  marks: number;
}

const MARKS: Record<string, number> = { S: 1, D: 2, T: 3 };

export function hitOf(dart: string): Hit | null {
  if (dart === MISS) return null;
  return { target: Number(dart.slice(1)) as CricketTarget, marks: MARKS[dart[0]!]! };
}

export interface CricketGame {
  /** Made when the game starts, so the server stores a game sent twice only once. */
  gameId: string;
  botLevel: number;
  firstThrower: Thrower;
  /** Each visit so far, the throwers taking turns from `firstThrower`. Three darts each, but the last can be shorter. */
  visits: string[][];
}

export function newGame(gameId: string, botLevel: number, firstThrower: Thrower): CricketGame {
  return { gameId, botLevel, firstThrower, visits: [] };
}

/** One player's figures. */
export interface Side {
  /** Marks on each target, up to 3. */
  marks: Record<CricketTarget, number>;
  points: number;
  /** The marks that counted, towards closing or for points: what MPR is made of. */
  counted: number;
  darts: number;
  /** The dart (the player's own count) that closed each target closed so far. */
  closedAt: Partial<Record<CricketTarget, number>>;
}

export type Standing = Record<Thrower, Side>;

const emptySide = (): Side => ({
  marks: { 20: 0, 19: 0, 18: 0, 17: 0, 16: 0, 15: 0, 25: 0 },
  points: 0,
  counted: 0,
  darts: 0,
  closedAt: {},
});

export const startingStanding = (): Standing => ({ player: emptySide(), bot: emptySide() });

export const opponentOf = (thrower: Thrower): Thrower => (thrower === "player" ? "bot" : "player");

/** Who throws a visit: they take turns from the first thrower. */
export const throwerOf = (firstThrower: Thrower, visitIndex: number): Thrower =>
  visitIndex % 2 === 0 ? firstThrower : opponentOf(firstThrower);

export const isClosed = (side: Side, target: CricketTarget): boolean => side.marks[target] >= MARKS_TO_CLOSE;

export const hasClosedAll = (side: Side): boolean => TARGETS.every((target) => isClosed(side, target));

/** Whether a player has won: every target closed, and level or ahead on points. */
export function hasWon(standing: Standing, thrower: Thrower): boolean {
  return hasClosedAll(standing[thrower]) && standing[thrower].points >= standing[opponentOf(thrower)].points;
}

/** The standing after one more dart. */
export function throwDart(standing: Standing, thrower: Thrower, dart: string): Standing {
  const side = standing[thrower];
  const next: Side = { ...side, marks: { ...side.marks }, closedAt: { ...side.closedAt }, darts: side.darts + 1 };
  const hit = hitOf(dart);
  if (hit !== null) {
    const had = side.marks[hit.target];
    const closing = Math.min(hit.marks, MARKS_TO_CLOSE - had);
    const scoring = isClosed(standing[opponentOf(thrower)], hit.target) ? 0 : hit.marks - closing;
    next.marks[hit.target] = had + closing;
    next.points += scoring * hit.target;
    next.counted += closing + scoring;
    if (closing > 0 && isClosed(next, hit.target)) next.closedAt[hit.target] = next.darts;
  }
  return { ...standing, [thrower]: next };
}

/** Where the visits have got to: the standing, the winner if there is one, and whether any dart came after the win. */
export interface Replay {
  standing: Standing;
  winner: Thrower | null;
  dartsAfterWin: boolean;
}

export function replay(firstThrower: Thrower, visits: readonly (readonly string[])[]): Replay {
  let standing = startingStanding();
  let winner: Thrower | null = null;
  let dartsAfterWin = false;
  visits.forEach((visit, index) => {
    const thrower = throwerOf(firstThrower, index);
    for (const dart of visit) {
      if (winner !== null) dartsAfterWin = true;
      standing = throwDart(standing, thrower, dart);
      if (winner === null && hasWon(standing, thrower)) winner = thrower;
    }
  });
  return { standing, winner, dartsAfterWin };
}

export const standingOf = (game: CricketGame): Standing => replay(game.firstThrower, game.visits).standing;

export const winnerOf = (game: CricketGame): Thrower | null => replay(game.firstThrower, game.visits).winner;

export const isFinished = (game: CricketGame): boolean => winnerOf(game) !== null;

const lastOf = (game: CricketGame): readonly string[] | undefined => game.visits[game.visits.length - 1];

/** Who throws next: whoever's visit isn't over, or else the other player. */
export function toThrow(game: CricketGame): Thrower {
  const last = lastOf(game);
  if (last === undefined) return game.firstThrower;
  const next = throwerOf(game.firstThrower, game.visits.length);
  return last.length < DARTS_PER_VISIT ? opponentOf(next) : next;
}

/** Whether another dart can be thrown: the game isn't over, and the last round isn't used up. */
export function canThrow(game: CricketGame): boolean {
  const roundsUsed = game.visits.length >= 2 * MAX_ROUNDS && lastOf(game)!.length === DARTS_PER_VISIT;
  return !roundsUsed && !isFinished(game);
}

/** The visits with one more dart, in the visit in progress or a new one. */
function withDart(visits: readonly string[][], dart: string): string[][] {
  const last = visits[visits.length - 1];
  if (last === undefined || last.length === DARTS_PER_VISIT) return [...visits, [dart]];
  return [...visits.slice(0, -1), [...last, dart]];
}

/** Enters the player's dart. Changes nothing if it isn't a dart, or it isn't their turn. */
export function enterDart(game: CricketGame, dart: string): CricketGame {
  if (!isDart(dart) || !canThrow(game) || toThrow(game) !== "player") return game;
  return { ...game, visits: withDart(game.visits, dart) };
}

/** Adds the bot's visit (lib/bot's throwCricketVisit). Changes nothing if it isn't the bot's turn. */
export function addBotVisit(game: CricketGame, darts: readonly string[]): CricketGame {
  if (!canThrow(game) || toThrow(game) !== "bot") return game;
  return { ...game, visits: [...game.visits, [...darts]] };
}

/** Whether there's a dart of the player's to take back: any, before the game is over. */
export function canUndo(game: CricketGame): boolean {
  return !isFinished(game) && game.visits.some((_, index) => throwerOf(game.firstThrower, index) === "player");
}

/**
 * Takes back the player's last dart. If the bot has thrown since, its visit goes too: it threw at what that dart left,
 * and throws the same visit again (its darts are seeded) if the same dart is entered again.
 */
export function undo(game: CricketGame): CricketGame {
  if (!canUndo(game)) return game;
  let visits = game.visits;
  // The last visit is the bot's when the next is the player's.
  if (throwerOf(game.firstThrower, visits.length) === "player") visits = visits.slice(0, -1);
  const last = visits[visits.length - 1]!;
  return { ...game, visits: last.length === 1 ? visits.slice(0, -1) : [...visits.slice(0, -1), last.slice(0, -1)] };
}

/** A target both players have closed: nothing more on it counts. */
export const isDead = (standing: Standing, target: CricketTarget): boolean =>
  isClosed(standing.player, target) && isClosed(standing.bot, target);

/** What a dart would do for a thrower: the marks they'd have on its target after it, and the points it would score. */
export interface Effect {
  target: CricketTarget;
  marksAfter: number;
  /** Whether it closes the target, which was open. */
  closes: boolean;
  points: number;
}

/** What a dart would do for a thrower, from the standing. Null for a miss. */
export function effectOf(standing: Standing, thrower: Thrower, dart: string): Effect | null {
  const hit = hitOf(dart);
  if (hit === null) return null;
  const before = standing[thrower];
  const after = throwDart(standing, thrower, dart)[thrower];
  return {
    target: hit.target,
    marksAfter: after.marks[hit.target],
    closes: !isClosed(before, hit.target) && isClosed(after, hit.target),
    points: after.points - before.points,
  };
}

/** What a dart would do, as the choice of bed says it: "Closes 18 · +18", "+40 points" or "2 of 3 marks". */
export function describeEffect({ target, marksAfter, closes, points }: Effect): string {
  if (closes) return points > 0 ? `Closes ${targetName(target)} · +${points}` : `Closes ${targetName(target)}`;
  if (points > 0) return `+${points} points`;
  if (marksAfter < MARKS_TO_CLOSE) return `${marksAfter} of 3 marks`;
  return "No points";
}

/** A dart as a visit's slot shows it: "T20", "25" (the outer bull), "Bull" (the bullseye) or "Miss". */
export function dartLabel(dart: string): string {
  if (dart === MISS) return "Miss";
  if (dart === "S25") return "25";
  if (dart === "D25") return "Bull";
  return dart;
}

/**
 * The darts the board shows (D8): the player's in the visit they're throwing, or else the bot's last visit, which stays
 * until the player's first dart. None before anyone has thrown.
 */
export function shownDarts(game: CricketGame): { thrower: Thrower; darts: readonly string[] } | null {
  const last = lastOf(game);
  if (last === undefined) return null;
  // The last visit is the other player's to the one who'd throw the next.
  return { thrower: opponentOf(throwerOf(game.firstThrower, game.visits.length)), darts: last };
}

/** Marks per round, to two decimal places when shown: the marks that counted, per three darts. 0 before any dart. */
export function mprOf(side: Side): number {
  return side.darts === 0 ? 0 : (side.counted / side.darts) * DARTS_PER_VISIT;
}

export const formatMpr = (mpr: number): string => mpr.toFixed(2);

/** MPR in hundredths, as the personal best is kept: an integer, so the server compares it exactly. */
export const mprHundredths = (side: Side): number => Math.round(mprOf(side) * 100);

/** The targets a player closed, in the order they closed them, with the dart (their own count) that did it. */
export function closingOrder(side: Side): { target: CricketTarget; dart: number }[] {
  return TARGETS.filter((target) => side.closedAt[target] !== undefined)
    .map((target) => ({ target, dart: side.closedAt[target]! }))
    .sort((a, b) => a.dart - b.dart);
}

/** "Bull" or the number. */
export const targetName = (target: CricketTarget): string => (target === 25 ? "Bull" : String(target));

/** The bot's level is one of the six. */
export const isBotLevel = (level: unknown): level is number =>
  Number.isInteger(level) && (level as number) >= MIN_BOT_LEVEL && (level as number) <= MAX_BOT_LEVEL;

/**
 * Whether a game could have been played this way: a level and first thrower that exist; at most 50 visits each; each
 * visit 1 to 3 darts, all but the last three; and no dart after the game was won.
 */
export function isPossible(game: CricketGame): boolean {
  const { visits } = game;
  const shaped =
    isBotLevel(game.botLevel) &&
    (game.firstThrower === "player" || game.firstThrower === "bot") &&
    visits.length <= 2 * MAX_ROUNDS &&
    visits.every(
      (visit, index) =>
        visit.length >= 1 &&
        visit.length <= DARTS_PER_VISIT &&
        (index === visits.length - 1 || visit.length === DARTS_PER_VISIT) &&
        visit.every(isDart),
    );
  return shaped && !replay(game.firstThrower, visits).dartsAfterWin;
}

/** POST /practice/cricket's body, for a finished game. The server replays it for the result. */
export function cricketRequest(game: CricketGame): {
  gameId: string;
  botLevel: number;
  firstThrower: Thrower;
  visits: string[][];
} {
  return {
    gameId: game.gameId,
    botLevel: game.botLevel,
    firstThrower: game.firstThrower,
    visits: game.visits.map((visit) => [...visit]),
  };
}
