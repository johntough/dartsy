import { MAX_ROUNDS, type Standing, type Thrower, hasWon, mprOf, opponentOf, startingStanding, throwDart } from "@/lib/cricket";
import { throwCricketVisit } from "./bot";
import type { Spread } from "./gaussian";
import type { Rng } from "./rng";

export interface CricketSimulationStats {
  games: number;
  /** The bot's marks per round over every game. */
  mpr: number;
  /** The fraction of games the bot won: the rest the opponent won, or hit the round limit. */
  winRate: number;
  /** The fraction that hit the 50-round limit with no winner. */
  unfinished: number;
  /** Rounds per game, both players' visits counted as one round. */
  roundsPerGame: number;
}

/** The standing as the opponent sees it, so the bot's strategy can throw its visits too. */
const swapped = (standing: Standing): Standing => ({ player: standing.bot, bot: standing.player });

/**
 * Plays `games` games of cricket between the bot and an opponent bot, who take turns to throw first, and returns the
 * bot's figures (spec: cricket, D6): its MPR against an opponent is what a player sees.
 */
export function simulateCricket(games: number, spread: Spread, opponent: Spread, rng: Rng): CricketSimulationStats {
  let counted = 0, darts = 0, wins = 0, unfinished = 0, rounds = 0;
  for (let game = 0; game < games; game++) {
    let standing = startingStanding();
    let thrower: Thrower = game % 2 === 0 ? "bot" : "player";
    let winner: Thrower | null = null;
    let visits = 0;
    for (; winner === null && visits < 2 * MAX_ROUNDS; visits++, thrower = opponentOf(thrower)) {
      const view = thrower === "bot" ? standing : swapped(standing);
      for (const dart of throwCricketVisit(view, thrower === "bot" ? spread : opponent, rng)) {
        standing = throwDart(standing, thrower, dart);
      }
      if (hasWon(standing, thrower)) winner = thrower;
    }
    counted += standing.bot.counted;
    darts += standing.bot.darts;
    rounds += visits / 2;
    if (winner === "bot") wins++;
    if (winner === null) unfinished++;
  }
  return {
    games,
    mpr: mprOf({ ...startingStanding().bot, counted, darts }),
    winRate: wins / games,
    unfinished: unfinished / games,
    roundsPerGame: rounds / games,
  };
}
