import { describe, expect, it } from "vitest";
import { arrived, backFrom, opened, startTrail, swapped, switchedTab } from "@/lib/trail";

const LIST = "/tournaments?tab=results";
const VENUE = "/tournaments/venue?key=the-crown";
const CUP = "/tournament?id=1";
const FALLBACK = "/tournaments";

describe("the trail of screens behind the one showing", () => {
  it("has nothing behind the first screen: Back goes to the fallback", () => {
    expect(backFrom(startTrail(CUP), FALLBACK)).toEqual({ swap: FALLBACK });
  });

  it("goes back through the history to the screen it was opened from", () => {
    const trail = opened(opened(startTrail(LIST), VENUE), CUP);

    expect(trail.entries).toEqual([LIST, VENUE, CUP]);
    expect(backFrom(trail, FALLBACK)).toBe("history");
    expect(arrived(trail, CUP)).toBe(trail);
  });

  it("follows the browser's Back along the trail", () => {
    const trail = arrived(opened(opened(startTrail(LIST), VENUE), CUP), VENUE);

    expect(trail.entries).toEqual([LIST, VENUE]);
    expect(backFrom(trail, FALLBACK)).toBe("history");
  });

  it("doesn't add a screen opened twice, as by a double tap", () => {
    const trail = opened(startTrail(LIST), CUP);

    expect(opened(trail, CUP)).toBe(trail);
  });

  it("goes back to where a tab's screen was opened from, not to the tab just left", () => {
    const away = switchedTab(opened(startTrail(LIST), CUP), "/practice");
    const returned = switchedTab(away, CUP);

    expect(returned.entries).toEqual([CUP]);
    expect(backFrom(returned, FALLBACK)).toEqual({ swap: LIST });
  });

  it("goes to where it was opened from after the browser's buttons lead somewhere off the trail", () => {
    const trail = arrived(switchedTab(opened(opened(startTrail(LIST), VENUE), CUP), "/practice"), CUP);

    expect(trail.entries).toEqual([CUP]);
    expect(backFrom(trail, FALLBACK)).toEqual({ swap: VENUE });
  });

  it("gives a screen shown in another's place that one's Back", () => {
    const trail = swapped(opened(startTrail(LIST), "/tournaments/new"), CUP);

    expect(trail.entries).toEqual([LIST, CUP]);
    expect(backFrom(switchedTab(trail, CUP), FALLBACK)).toEqual({ swap: LIST });
  });

  it("has nowhere known behind a screen shown in the first one's place, as after signing in", () => {
    const trail = swapped(startTrail("/"), CUP);

    expect(trail).toEqual(startTrail(CUP));
    expect(CUP in trail.openedFrom).toBe(false);
    expect(backFrom(trail, FALLBACK)).toEqual({ swap: FALLBACK });
  });
});
