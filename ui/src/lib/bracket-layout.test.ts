import { describe, expect, it } from "vitest";
import { bracketHeight, CARD_HEIGHT, cardTop, SLOT_HEIGHT } from "@/lib/bracket-layout";

const centre = (round: number, position: number) => cardTop(round, position) + CARD_HEIGHT / 2;

describe("bracket layout", () => {
  it("gives each first-round match a slot, its card centred in it", () => {
    expect([CARD_HEIGHT, SLOT_HEIGHT]).toEqual([88, 104]);
    expect([0, 1, 2].map((position) => cardTop(0, position))).toEqual([8, 112, 216]);
  });

  it("centres each later card between the two cards that feed it", () => {
    for (let round = 1; round <= 8; round++) {
      for (let position = 0; position < 4; position++) {
        expect(centre(round, position)).toBe((centre(round - 1, 2 * position) + centre(round - 1, 2 * position + 1)) / 2);
      }
    }
  });

  it("is as tall as its first round's slots", () => {
    expect(bracketHeight(4)).toBe(416);
    expect(bracketHeight(256)).toBe(256 * 104);
  });
});
