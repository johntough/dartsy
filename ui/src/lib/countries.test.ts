import { describe, expect, it } from "vitest";
import { ALL_COUNTRIES, OTHER_COUNTRIES, PRIORITY_COUNTRIES } from "@/lib/countries";

/*
 * A country's code is what's saved as a player's location (on the server, and in every match they play) and turned
 * back into a flag on the scoreboard, so the list must be consistent.
 */

/**
 * The flag emoji for a code: for an ISO 3166-1 country (GB), each letter as a regional indicator symbol; for a UK home
 * nation (ISO 3166-2, GB-SCT), a black flag, the code in lowercase tag characters, and a cancel tag. Unicode has no
 * recommended flag for Northern Ireland, so it shows the UK's.
 */
function flagFor(code: string): string {
  if (code === "GB-NIR") return flagFor("GB");
  if (/^[A-Z]{2}$/.test(code)) {
    return String.fromCodePoint(...[...code].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 0x41));
  }
  const tags = [...code.replace("-", "").toLowerCase()].map((letter) => 0xe0000 + letter.charCodeAt(0));
  return String.fromCodePoint(0x1f3f4, ...tags, 0xe007f);
}

describe("countries", () => {
  it("has a unique code for each country, and its flag", () => {
    const codes = ALL_COUNTRIES.map((country) => country.code);

    expect(new Set(codes).size).toBe(codes.length);
    for (const { code, flag, name } of ALL_COUNTRIES) {
      expect(code, name).toMatch(/^([A-Z]{2}|GB-(ENG|SCT|WLS|NIR))$/);
      expect(flag, name).toBe(flagFor(code));
      expect(name.trim(), code).not.toBe("");
    }
  });

  it("splits into priority and other countries, each country in exactly one", () => {
    // Every priority code is in the list (a typo there would quietly drop it).
    expect(PRIORITY_COUNTRIES.map((c) => c.code).sort()).toEqual(["GB", "GB-ENG", "GB-NIR", "GB-SCT", "GB-WLS", "IE"]);
    expect([...PRIORITY_COUNTRIES, ...OTHER_COUNTRIES].map((c) => c.code).sort()).toEqual(
      ALL_COUNTRIES.map((c) => c.code).sort(),
    );
  });
});
