import { describe, expect, it } from "vitest";
import { BOARD_ORDER, RADII, SEGMENT_ANGLE, polar, segmentCentre, segmentPath } from "@/lib/dartboard";

describe("the board", () => {
  it("has the numbers in a dartboard's order, clockwise from 20 at the top", () => {
    expect(BOARD_ORDER).toEqual([20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]);
    expect([...BOARD_ORDER].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(SEGMENT_ANGLE).toBe(18);
  });

  it("puts each segment's middle where it belongs: 20 up, 6 right, 3 down, 11 left", () => {
    expect(segmentCentre(20)).toBe(0);
    expect(segmentCentre(1)).toBe(18);
    expect(segmentCentre(6)).toBe(90);
    expect(segmentCentre(3)).toBe(180);
    expect(segmentCentre(11)).toBe(270);
    expect(segmentCentre(5)).toBe(342);
  });

  it("has no segment 0 or 21", () => {
    expect(() => segmentCentre(0)).toThrow(RangeError);
    expect(() => segmentCentre(21)).toThrow("No segment 21 on a dartboard");
  });

  it("has the rings in order, from the bull out", () => {
    const radii = [RADII.innerBull, RADII.outerBull, RADII.trebleInner, RADII.trebleOuter, RADII.doubleInner, RADII.doubleOuter, RADII.numbers];
    expect(radii).toEqual([...radii].sort((a, b) => a - b));
  });
});

describe("polar", () => {
  it("is clockwise from straight up, with y down as in SVG", () => {
    expect(polar(10, 0)).toEqual({ x: 0, y: -10 });
    expect(polar(10, 90)).toEqual({ x: 10, y: 0 });
    expect(polar(10, 180)).toEqual({ x: 0, y: 10 });
    expect(polar(10, 270)).toEqual({ x: -10, y: 0 });
  });

  it("rounds to two decimal places", () => {
    expect(polar(100, 9)).toEqual({ x: 15.64, y: -98.77 });
  });
});

describe("segmentPath", () => {
  it("is the double ring of 20: from 9° left of the top to 9° right, between the double's radii", () => {
    expect(segmentPath(20, 162, 170)).toBe(
      "M -25.34 -160.01 L -26.59 -167.91 A 170 170 0 0 1 26.59 -167.91 L 25.34 -160.01 A 162 162 0 0 0 -25.34 -160.01 Z",
    );
  });

  it("turns with the segment: 6's double is on the right", () => {
    expect(segmentPath(6, 162, 170)).toMatch(/^M 160\.01 -25\.34 L 167\.91 -26\.59 A 170 170 0 0 1 167\.91 26\.59/);
  });
});
