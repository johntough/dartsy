import { encode } from "uqr";

/*
 * The QR code that pairs a device to a board (spec: tournament-board-scoring, Pairing). Drawn in the browser, so the
 * code in it goes nowhere else.
 */

/** Light space round the code, in modules, which scanners need to find it. */
const QUIET_ZONE = 4;

/**
 * The link a board's device opens. The code is in the fragment, which browsers never send to a server, so it's in
 * nobody's logs.
 */
export function pairingLink(origin: string, pairing: string): string {
  return `${origin}/board#pair=${pairing}`;
}

/** The pairing code in the fragment of a link the device opened, if there is one. */
export function pairingFromHash(hash: string): string | undefined {
  return /^#pair=(.+)/.exec(hash)?.[1];
}

/** A QR code as an SVG path of its dark modules, each one unit square, in a box `size` units wide. */
export function qrPath(text: string): { size: number; path: string } {
  // M: still reads with 15% of it lost to glare or a cracked screen.
  const { size, data } = encode(text, { ecc: "M", border: QUIET_ZONE });
  const path = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join("");
  return { size, path };
}
