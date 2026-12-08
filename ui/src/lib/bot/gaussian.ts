import type { Rng } from "./rng";
import type { Point } from "./board";

/** Two independent standard normal values from two uniform draws (Box–Muller). */
export function standardNormalPair(rng: Rng): [number, number] {
  // 1 - rng() is in (0, 1], so the log is finite.
  const radius = Math.sqrt(-2 * Math.log(1 - rng()));
  const angle = 2 * Math.PI * rng();
  return [radius * Math.cos(angle), radius * Math.sin(angle)];
}

/** Spread of the throw in mm: one standard deviation left/right (x) and up/down (y). */
export interface Spread {
  x: number;
  y: number;
}

/** Where a dart aimed at `aim` lands: a draw from the 2D normal distribution centred on the aim. */
export function sampleLanding(aim: Point, spread: Spread, rng: Rng): Point {
  const [z1, z2] = standardNormalPair(rng);
  return { x: aim.x + spread.x * z1, y: aim.y + spread.y * z2 };
}
