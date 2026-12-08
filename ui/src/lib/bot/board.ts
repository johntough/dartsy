/*
 * Dartboard geometry, in millimetres, origin at the centre of the bull, +y up. Standard board dimensions; wires are
 * treated as having no width.
 */

export interface Point {
  x: number;
  y: number;
}

export const RADIUS = {
  bull: 6.35,
  outerBull: 15.9,
  trebleInner: 99,
  trebleOuter: 107,
  doubleInner: 162,
  doubleOuter: 170,
} as const;

/** Numbers clockwise from the top. Each segment is 18° wide; 20 is centred straight up. */
export const SEGMENTS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5] as const;

export type Target =
  | { ring: "single" | "double" | "treble"; number: number }
  | { ring: "outerBull" }
  | { ring: "bull" };

export type Ring = "single" | "double" | "treble" | "outerBull" | "bull" | "miss";

/** Where a dart landed and what it scored. A double (including the bull) can finish a leg. */
export interface Hit {
  ring: Ring;
  /** The segment's number; 25 for either bull; 0 for a miss. */
  number: number;
  score: number;
  isDouble: boolean;
  label: string;
}

const MULTIPLIER = { single: 1, double: 2, treble: 3 } as const;
const PREFIX = { single: "S", double: "D", treble: "T" } as const;

export function targetScore(target: Target): number {
  if (target.ring === "bull") return 50;
  if (target.ring === "outerBull") return 25;
  return target.number * MULTIPLIER[target.ring];
}

export function targetLabel(target: Target): string {
  if (target.ring === "bull") return "Bull";
  if (target.ring === "outerBull") return "25";
  return `${PREFIX[target.ring]}${target.number}`;
}

export function isFinishingTarget(target: Target): boolean {
  return target.ring === "double" || target.ring === "bull";
}

/** The segment index (0 = 20 at the top) a point lies in. */
function segmentIndexAt(x: number, y: number): number {
  // Degrees clockwise from straight up, in [0, 360).
  const clockwise = ((90 - (Math.atan2(y, x) * 180) / Math.PI) % 360 + 360) % 360;
  return Math.floor((clockwise + 9) / 18) % 20;
}

export function scoreAt({ x, y }: Point): Hit {
  const r = Math.hypot(x, y);
  if (r <= RADIUS.bull) return { ring: "bull", number: 25, score: 50, isDouble: true, label: "Bull" };
  if (r <= RADIUS.outerBull) return { ring: "outerBull", number: 25, score: 25, isDouble: false, label: "25" };
  if (r > RADIUS.doubleOuter) return { ring: "miss", number: 0, score: 0, isDouble: false, label: "Miss" };

  const number = SEGMENTS[segmentIndexAt(x, y)];
  const ring = r > RADIUS.doubleInner ? "double" : r > RADIUS.trebleInner && r <= RADIUS.trebleOuter ? "treble" : "single";
  return {
    ring,
    number,
    score: number * MULTIPLIER[ring],
    isDouble: ring === "double",
    label: `${PREFIX[ring]}${number}`,
  };
}

/** Radius the bot aims at for each ring: the middle of the ring; singles aim at the fat outer single area. */
const AIM_RADIUS = {
  single: (RADIUS.trebleOuter + RADIUS.doubleInner) / 2,
  treble: (RADIUS.trebleInner + RADIUS.trebleOuter) / 2,
  double: (RADIUS.doubleInner + RADIUS.doubleOuter) / 2,
} as const;

export function aimPoint(target: Target): Point {
  if (target.ring === "bull") return { x: 0, y: 0 };
  // The middle of the outer bull ring, straight up.
  if (target.ring === "outerBull") return { x: 0, y: (RADIUS.bull + RADIUS.outerBull) / 2 };

  const index = SEGMENTS.indexOf(target.number as (typeof SEGMENTS)[number]);
  if (index < 0) throw new Error(`No segment ${target.number}`);
  const radians = ((90 - index * 18) * Math.PI) / 180;
  const radius = AIM_RADIUS[target.ring];
  return { x: radius * Math.cos(radians), y: radius * Math.sin(radians) };
}
