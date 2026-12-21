import type { Spread } from "./gaussian";
import { SPREAD_Y_RATIO } from "./levels";

/** A cricket bot's level (spec: cricket, D6). */
export interface CricketBotLevel {
  level: number;
  label: string;
  /** The marks per round the bot shows against a bot of the same level. */
  targetMpr: number;
  /** Left/right spread of every dart, one standard deviation, in mm. */
  sigmaX: number;
}

/**
 * Calibrated 2026-12-21 (10,000 games a level against the same level): each level beats the one below 68–97% of the
 * time; a Beginner game takes about 29 rounds, a Tour card one about 5. The sigma values come from
 * `npm run calibrate:cricket-bot`; re-run it after changing a target or the strategy.
 */
export const CRICKET_BOT_LEVELS: readonly CricketBotLevel[] = [
  { level: 1, label: "Beginner", targetMpr: 0.8, sigmaX: 42.6 },
  { level: 2, label: "Pub player", targetMpr: 1.5, sigmaX: 23.5 },
  { level: 3, label: "Club player", targetMpr: 2.5, sigmaX: 14.6 },
  { level: 4, label: "County", targetMpr: 3.0, sigmaX: 12.2 },
  { level: 5, label: "Elite amateur", targetMpr: 3.5, sigmaX: 10.2 },
  { level: 6, label: "Tour card", targetMpr: 4.0, sigmaX: 8.6 },
];

export function cricketBotLevel(level: number): CricketBotLevel {
  const found = CRICKET_BOT_LEVELS.find((l) => l.level === level);
  if (!found) throw new Error(`No cricket bot level ${level}`);
  return found;
}

export function cricketSpreadFor(level: number): Spread {
  const { sigmaX } = cricketBotLevel(level);
  return { x: sigmaX, y: sigmaX * SPREAD_Y_RATIO };
}
