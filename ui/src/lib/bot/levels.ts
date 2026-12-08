import type { Skill } from "./bot";

/** Up/down spread as a multiple of left/right: real throws scatter slightly more vertically. */
export const SPREAD_Y_RATIO = 1.2;

export interface BotLevel {
  level: number;
  label: string;
  /** The 3-dart average the bot shows in a match against an opponent of the same level. */
  targetAverage: number;
  /** The fraction of darts at a finishing double (or the bull) that hit. */
  targetCheckout: number;
  /** Left/right spread of scoring and set-up darts, one standard deviation, in mm. */
  sigmaX: number;
  /** Left/right spread of a dart at a double (or the bull) that would finish the leg, in mm. */
  finishingSigmaX: number;
}

/** The sigma values come from `npm run calibrate:bot`; re-run it after changing a target, the strategy or the ratio. */
export const BOT_LEVELS: readonly BotLevel[] = [
  { level: 1, label: "Novice", targetAverage: 25, targetCheckout: 0.10, sigmaX: 59.4, finishingSigmaX: 21.4 },
  { level: 2, label: "Beginner", targetAverage: 36, targetCheckout: 0.14, sigmaX: 28.7, finishingSigmaX: 17.4 },
  { level: 3, label: "Casual", targetAverage: 46, targetCheckout: 0.18, sigmaX: 19.4, finishingSigmaX: 14.6 },
  { level: 4, label: "Pub player", targetAverage: 57, targetCheckout: 0.22, sigmaX: 14.6, finishingSigmaX: 12.5 },
  { level: 5, label: "Club player", targetAverage: 67, targetCheckout: 0.26, sigmaX: 11.8, finishingSigmaX: 10.9 },
  { level: 6, label: "County", targetAverage: 78, targetCheckout: 0.29, sigmaX: 9.3, finishingSigmaX: 9.8 },
  { level: 7, label: "Elite amateur", targetAverage: 88, targetCheckout: 0.33, sigmaX: 7.6, finishingSigmaX: 8.7 },
  { level: 8, label: "Tour card", targetAverage: 99, targetCheckout: 0.37, sigmaX: 6.0, finishingSigmaX: 7.7 },
  { level: 9, label: "World class", targetAverage: 109, targetCheckout: 0.41, sigmaX: 4.8, finishingSigmaX: 6.9 },
  { level: 10, label: "Legend", targetAverage: 120, targetCheckout: 0.45, sigmaX: 3.9, finishingSigmaX: 6.2 },
];

export function botLevel(level: number): BotLevel {
  const found = BOT_LEVELS.find((l) => l.level === level);
  if (!found) throw new Error(`No bot level ${level}`);
  return found;
}

const spread = (sigmaX: number) => ({ x: sigmaX, y: sigmaX * SPREAD_Y_RATIO });

export function skillFor(level: number): Skill {
  const { sigmaX, finishingSigmaX } = botLevel(level);
  return { scoring: spread(sigmaX), finishing: spread(finishingSigmaX) };
}
