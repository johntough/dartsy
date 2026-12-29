import { describe, expect, it } from "vitest";
import type { Venue } from "@/lib/tournament";
import { canAddVenue, exactVenue, matchVenues, MAX_SUGGESTIONS, normaliseKey, VENUE_NAME_MAX_LENGTH, isVenue, mergeVenues, savedSpelling } from "@/lib/venues";

const venue = (displayName: string): Venue => ({
  venueKey: normaliseKey(displayName),
  displayName,
  tournamentCount: 1,
  lastTournamentAt: "2026-12-01T19:00:00.000Z",
});

const VENUES = ["The Rose & Crown", "Crown Inn", "The Plough", "Arrows Club", "The Crown"].map(venue);
const names = (venues: Venue[]) => venues.map((v) => v.displayName);

describe("normaliseKey", () => {
  it.each([
    ["The Rose & Crown", "the-rose-and-crown"],
    ["  the   ROSE and crown! ", "the-rose-and-crown"],
    ["O'Neill's", "oneills"],
    ["Café 22", "café-22"],
    ["!!!", ""],
  ])("%j is %j", (name, key) => {
    expect(normaliseKey(name)).toBe(key);
  });
});

describe("matchVenues", () => {
  it("finds venues whose names contain what's typed, those starting with it first, each alphabetically", () => {
    expect(names(matchVenues(VENUES, "crown"))).toEqual(["Crown Inn", "The Crown", "The Rose & Crown"]);
    expect(names(matchVenues(VENUES, "THE"))).toEqual(["The Crown", "The Plough", "The Rose & Crown"]);
  });

  it("matches across punctuation and &", () => {
    expect(names(matchVenues(VENUES, "rose and"))).toEqual(["The Rose & Crown"]);
    expect(names(matchVenues(VENUES, "rose & c"))).toEqual(["The Rose & Crown"]);
  });

  it("suggests nothing for nothing typed, or no match", () => {
    expect(matchVenues(VENUES, "")).toEqual([]);
    expect(matchVenues(VENUES, " ! ")).toEqual([]);
    expect(matchVenues(VENUES, "zzz")).toEqual([]);
  });

  it(`suggests at most ${MAX_SUGGESTIONS}, or the limit given`, () => {
    const lots = Array.from({ length: 12 }, (_, i) => venue(`Club ${String(i).padStart(2, "0")}`));
    expect(matchVenues(lots, "club")).toHaveLength(8);
    expect(matchVenues(lots, "club", 3).map((v) => v.displayName)).toEqual(["Club 00", "Club 01", "Club 02"]);
  });
});

describe("exactVenue and canAddVenue", () => {
  it("find a saved venue however it's typed, and don't offer to add it again", () => {
    expect(exactVenue(VENUES, "the rose and crown")?.displayName).toBe("The Rose & Crown");
    expect(canAddVenue(VENUES, "the rose and crown")).toBe(false);
    expect(exactVenue(VENUES, "Rose")).toBeUndefined();
  });

  it("offer to add a new venue match-engine will accept", () => {
    expect(canAddVenue(VENUES, " The Bell ")).toBe(true);
    expect(canAddVenue([], "x".repeat(VENUE_NAME_MAX_LENGTH))).toBe(true);
    expect(canAddVenue([], `  ${"x".repeat(VENUE_NAME_MAX_LENGTH)}  `)).toBe(true);
  });

  it("don't offer a name match-engine would refuse", () => {
    expect(canAddVenue([], "")).toBe(false);
    expect(canAddVenue([], "?!")).toBe(false);
    expect(canAddVenue([], "x".repeat(41))).toBe(false);
    expect(canAddVenue([], "The\u0000Bell")).toBe(false);
  });
});

describe("isVenue", () => {
  it("takes the home team's, or a neutral venue with a name league-service accepts", () => {
    expect([null, "Town Hall", ` ${"x".repeat(40)} `].map(isVenue)).toEqual([true, true, true]);
    expect(["", " ", "x".repeat(41), "a\u0007", "?!"].map(isVenue)).toEqual([false, false, false, false, false]);
  });
});

describe("choosing a neutral venue", () => {
  it("lists each venue once, A to Z, by its first spelling", () => {
    expect(mergeVenues(["The Crown", "Anchor", "", "the crown!", "Town Hall"])).toEqual(["Anchor", "The Crown", "Town Hall"]);
  });

  it("uses a listed venue's own spelling for one typed another way", () => {
    expect(savedSpelling(["Anchor", "The Crown"], "the crown ")).toBe("The Crown");
    expect(savedSpelling(["Anchor", "The Crown"], "Crown")).toBe("Crown");
  });
});
