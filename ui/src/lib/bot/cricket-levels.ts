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
 * Calibrated 2026-12-21 (10,000 games a level against the same level): each level beats the one below 80–96% of the
 * time; a Novice game takes about 29 rounds, a Pro one about 6. The sigma values come from `npm run calibrate:cricket-bot`; re-run it after changing a target or the strategy. */
export const CRICKET_BOT_LEVELS: readonly CricketBotLevel[] = [
  { level: 1, label: "Novice", targetMpr: 0.8, sigmaX: 42.6 },
  { level: 2, label: "Pub", targetMpr: 1.4, sigmaX: 25.0 },
  { level: 3, label: "League", targetMpr: 2.0, sigmaX: 18.1 },
  { level: 4, label: "County", targetMpr: 2.7, sigmaX: 13.7 },
  { level: 5, label: "Pro", targetMpr: 3.4, sigmaX: 10.6 },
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
