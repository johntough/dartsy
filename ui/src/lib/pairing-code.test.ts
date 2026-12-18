import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { pairingFromHash, pairingLink, qrPath } from "@/lib/pairing-code";

const PAIRING = "00000000-0000-4000-8000-000000000001.8.abcdefghijklmnopqrstuv";

describe("pairingLink", () => {
  it("is this site's board page, with the code after the # so it's never sent to a server", () => {
    const link = pairingLink("https://www.dartsy.co.uk", PAIRING);
    expect(link).toBe(`https://www.dartsy.co.uk/board#pair=${PAIRING}`);
    expect(new URL(link).pathname + new URL(link).search).toBe("/board");
  });
});

describe("pairingFromHash", () => {
  it("reads the code back from the link's fragment", () => {
    expect(pairingFromHash(new URL(pairingLink("https://www.dartsy.co.uk", PAIRING)).hash)).toBe(PAIRING);
  });

  it.each(["", "#", "#pair=", "#other=x", "#xx#pair=x", "pair=x"])("finds none in %o", (hash) => {
    expect(pairingFromHash(hash)).toBeUndefined();
  });
});

describe("qrPath", () => {
  const link = pairingLink("https://www.dartsy.co.uk", PAIRING);
  const { size, path } = qrPath(link);
  const modules = [...path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map(([, x, y]) => [Number(x), Number(y)] as const);

  it("draws only whole modules, with the light border scanners need", () => {
    expect(path.replaceAll(/M\d+ \d+h1v1h-1z/g, "")).toBe("");
    const places = modules.flat();
    expect([Math.min(...places), Math.max(...places)]).toEqual([4, size - 5]);
  });

  it("can be scanned: a reader gets the link back", () => {
    const SCALE = 4;
    const width = size * SCALE;
    const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
    for (const [x, y] of modules) {
      for (let dy = 0; dy < SCALE; dy++) {
        for (let dx = 0; dx < SCALE; dx++) pixels.fill(0, ((y * SCALE + dy) * width + x * SCALE + dx) * 4, ((y * SCALE + dy) * width + x * SCALE + dx) * 4 + 3);
      }
    }
    expect(jsQR(pixels, width, width)?.data).toBe(link);
  });
});
