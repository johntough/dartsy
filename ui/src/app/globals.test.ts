import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

/*
 * The theme's contrast that axe can't check (a control's edge), or would only on a screen that shows it (an error).
 * WCAG AA: 3:1 for a control's edge, 4.5:1 for text.
 */

const css = readFileSync("src/app/globals.css", "utf8");

/** A colour of a theme, as linear light: each channel from 0 to 1. */
function colour(theme: ":root" | ".dark", name: string): number[] {
  const block = css.slice(css.indexOf(`${theme} {`)).split("}")[0]!;
  const [h, s, l] = new RegExp(`--${name}: ([\\d.]+) ([\\d.]+)% ([\\d.]+)%;`).exec(block)!.slice(1).map(Number) as [number, number, number];
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  return [0, 8, 4].map((n) => {
    const k = (n + h / 30) % 12;
    const channel = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
}

function contrast(a: number[], b: number[]): number {
  const [light, dark] = [a, b].map(([r, g, bl]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!).sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

test.each([":root", ".dark"] as const)("%s: controls' edges and error messages stand out", (theme) => {
  for (const background of ["background", "card", "secondary"]) {
    expect(contrast(colour(theme, "input"), colour(theme, background)), `input on ${background}`).toBeGreaterThanOrEqual(3);
  }
  expect(contrast(colour(theme, "destructive-foreground"), colour(theme, "destructive"))).toBeGreaterThanOrEqual(4.5);
});
