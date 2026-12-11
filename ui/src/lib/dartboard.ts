/*
 * A dartboard's geometry, for the Round the Board board (components/dartboard.tsx). Angles are in degrees, clockwise
 * from straight up; distances are in the SVG's units from the centre (the proportions of a real board, in mm).
 */

/** The numbers round the board, clockwise from the top. */
export const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5] as const;

/** Each segment is 18° wide. */
export const SEGMENT_ANGLE = 360 / BOARD_ORDER.length;

export const RADII = {
  innerBull: 6.35,
  outerBull: 15.9,
  trebleInner: 99,
  trebleOuter: 107,
  doubleInner: 162,
  doubleOuter: 170,
  numbers: 188,
} as const;

/** The angle at the middle of a number's segment: 0 for 20, at the top. */
export function segmentCentre(number: number): number {
  const index = BOARD_ORDER.indexOf(number as (typeof BOARD_ORDER)[number]);
  if (index === -1) throw new RangeError(`No segment ${number} on a dartboard`);
  return index * SEGMENT_ANGLE;
}

/** The point at `radius` from the centre, at `angle`. Rounded to 2 decimal places, to keep the SVG small. */
export function polar(radius: number, angle: number): { x: number; y: number } {
  const radians = (angle * Math.PI) / 180;
  const round = (n: number) => Math.round(n * 100) / 100 + 0;
  return { x: round(radius * Math.sin(radians)), y: round(-radius * Math.cos(radians)) };
}

/** An SVG path for the part of a number's segment between two radii: a single bed, the treble or the double. */
export function segmentPath(number: number, innerRadius: number, outerRadius: number): string {
  const centre = segmentCentre(number);
  const start = centre - SEGMENT_ANGLE / 2;
  const end = centre + SEGMENT_ANGLE / 2;
  const point = (radius: number, angle: number) => {
    const { x, y } = polar(radius, angle);
    return `${x} ${y}`;
  };
  return [
    `M ${point(innerRadius, start)}`,
    `L ${point(outerRadius, start)}`,
    `A ${outerRadius} ${outerRadius} 0 0 1 ${point(outerRadius, end)}`,
    `L ${point(innerRadius, end)}`,
    `A ${innerRadius} ${innerRadius} 0 0 0 ${point(innerRadius, start)}`,
    "Z",
  ].join(" ");
}
