import { describe, expect, it } from "vitest";
import { bracketHeight, CARD_HEIGHT, cardTop, MARKER_HEIGHT, SLOT_HEIGHT } from "@/lib/bracket-layout";

const centre = (round: number, position: number, below: number) => cardTop(round, position, below) + CARD_HEIGHT / 2;

describe("bracket layout", () => {
  it("gives each first-round match a slot, its card centred in it", () => {
    expect([CARD_HEIGHT, SLOT_HEIGHT]).toEqual([88, 104]);
    expect([0, 1, 2].map((position) => cardTop(0, position, 0))).toEqual([8, 112, 216]);
  });

  it("leaves room below each card for who marks it, inside its slot", () => {
    expect([0, 1, 2].map((position) => cardTop(0, position, MARKER_HEIGHT))).toEqual([8, 140, 272]);
    // As far from the bottom as the first is from the top, but for that room.
    expect(bracketHeight(3, MARKER_HEIGHT) - (272 + CARD_HEIGHT)).toBe(8 + MARKER_HEIGHT);
  });

  it("centres each later card between the two cards that feed it", () => {
    for (let round = 1; round <= 8; round++) {
      for (let position = 0; position < 4; position++) {
        for (const below of [0, MARKER_HEIGHT]) {
          expect(centre(round, position, below)).toBe((centre(round - 1, 2 * position, below) + centre(round - 1, 2 * position + 1, below)) / 2);
        }
      }
    }
  });

  it("is as tall as its first round's slots", () => {
    expect(bracketHeight(4, 0)).toBe(416);
    expect(bracketHeight(256, 0)).toBe(256 * 104);
  });
});
