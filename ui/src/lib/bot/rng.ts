/** A source of uniform random numbers in [0, 1), like Math.random. */
export type Rng = () => number;

/** A small, fast seeded generator (mulberry32), so tests and calibration are repeatable. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A seed from text (FNV-1a), with a number mixed in: a cricket bot's visit is seeded from the game ID and the visit's
 * number (spec: cricket, D7), so the same visit is thrown again after an undo or a refresh.
 */
export function seedOf(text: string, n: number): number {
  let hash = 0x811c9dc5;
  for (const char of `${text}#${n}`) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
  return hash;
}
