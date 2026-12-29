import { describe, expect, it } from "vitest";
import { MAX_TEAMS } from "@/lib/league";
import {
  addressProblem,
  addTeams,
  canDraw,
  canMoveTo,
  chosenDivisions,
  chosenNames,
  chosenRules,
  cleanDescription,
  DEFAULT_FORMAT,
  DEFAULT_RULES,
  divisionsProblem,
  formatText,
  isLeagueName,
  moveTeam,
  nameDivision,
  removeTeam,
  renameProblem,
  formatFrom,
  rulesFrom,
  seasonNameProblem,
  setupFrom,
  startLimits,
  startProblem,
  suggestAddress,
  toRules,
  typedAddress,
  withRules,
  withWin,
} from "@/lib/league-setup";

describe("suggestAddress", () => {
  it.each([
    ["Eastwick Darts", "eastwick-darts"],
    ["  EWDL  ", "ewdl"],
    ["Café & Bar Darts", "cafe-and-bar-darts"],
    ["O'Neill’s 2026/27", "oneills-2026-27"],
    ["Bjørn Straße Łódź", "bjorn-strasse-lodz"],
    ["Ægir Œuvre Đorđe", "aegir-oeuvre-dorde"],
    // As many whole words as fit in 30.
    ["The Very Long Name Of A Darts League", "the-very-long-name-of-a-darts"],
    ["Exactly Thirty Characters Long", "exactly-thirty-characters-long"],
    ["Pneumonoultramicroscopicsilicosis Darts", "pneumonoultramicroscopicsilico"],
    // Too short, and the tab's own screens.
    ["AB", "ab-league"],
    ["New", "new-league"],
    ["Season", "season-league"],
    ["join!", "join-league"],
    // No letters an address can have.
    ["東京", ""],
    ["!!!", ""],
    ["", ""],
  ])("%j is %j", (name, address) => {
    expect(suggestAddress(name)).toBe(address);
    if (address !== "") expect(addressProblem(address)).toBeNull();
  });
});

describe("typedAddress", () => {
  it("is in lower case, with hyphens for spaces", () => {
    expect(typedAddress(" East Wick ")).toBe("east-wick-");
  });
});

describe("addressProblem", () => {
  it.each([
    ["abc", null],
    ["a-1", null],
    ["a".repeat(30), null],
    ["ab", "Use at least 3 letters or digits"],
    ["a".repeat(31), "Use at most 30 characters"],
    ["café", "Use only the letters a to z, digits and hyphens"],
    ["ab_c", "Use only the letters a to z, digits and hyphens"],
    ["Abc", "Use only the letters a to z, digits and hyphens"],
    ["-abc", "Use single hyphens, between letters or digits"],
    ["abc-", "Use single hyphens, between letters or digits"],
    ["a--c", "Use single hyphens, between letters or digits"],
    ["new", '"new" is kept for Dartsy\'s own pages'],
  ])("%j: %j", (address, problem) => {
    expect(addressProblem(address)).toBe(problem);
  });
});

describe("isLeagueName", () => {
  it.each([
    ["Eastwick", true],
    [` ${"a".repeat(40)} `, true],
    ["a".repeat(41), false],
    ["", false],
    ["!?", false],
    ["Tab\there", false],
  ])("%j: %s", (name, isName) => {
    expect(isLeagueName(name)).toBe(isName);
  });
});

describe("cleanDescription", () => {
  it("keeps lines, makes anything invisible a space, and trims", () => {
    expect(cleanDescription(" Mondays\r\n8pm\rsharp\n\tBring darts\u200b! \n")).toBe("Mondays\n8pm\nsharp\n Bring darts !");
  });
});

describe("seasonNameProblem", () => {
  it.each([
    ["Winter 2027", null],
    ["a".repeat(30), null],
    [" ", "Enter a name"],
    ["a".repeat(31), "Names can be at most 30 characters"],
    ["Win\u0007ter", "Names can't contain special characters"],
    [" winter ", "This league already has a season called winter"],
  ])("%j: %j", (name, problem) => {
    expect(seasonNameProblem(name, ["Winter", "Summer"])).toBe(problem);
  });
});

describe("the divisions", () => {
  const two = setupFrom([["Anchor", "Bell"], ["Crown"]]);

  it("have a list for each there could be, of which the first are chosen", () => {
    expect(two).toEqual({ count: 2, divisions: [["Anchor", "Bell"], ["Crown"], [], [], []], names: ["", "", "", "", ""] });
    expect(chosenDivisions(two)).toEqual([["Anchor", "Bell"], ["Crown"]]);
    expect(chosenDivisions({ ...two, count: 1 })).toEqual([["Anchor", "Bell"]]);
    // And come back when more are chosen again.
    expect(chosenDivisions({ ...two, count: 3 })).toEqual([["Anchor", "Bell"], ["Crown"], []]);
  });

  it("take one team or a pasted list, skipping blank lines", () => {
    expect(addTeams(two, 1, " Dolphin ")).toEqual({ setup: setupFrom([["Anchor", "Bell"], ["Crown", "Dolphin"]]), refused: [] });
    const { setup, refused } = addTeams(two, 1, "Dolphin\r\n\r\nEagle\tFox\n");
    expect(chosenDivisions(setup)[1]).toEqual(["Crown", "Dolphin", "Eagle", "Fox"]);
    expect(refused).toEqual([]);
  });

  it("refuse a team already in the league, saying where, a long name and special characters, keeping the rest", () => {
    const { setup, refused } = addTeams(two, 1, `BELL\nDolphin\ndolphin\n${"x".repeat(31)}\nA\u0007b\n${"y".repeat(30)}`);

    expect(chosenDivisions(setup)[1]).toEqual(["Crown", "Dolphin", "y".repeat(30)]);
    expect(refused).toEqual([
      "BELL is already in Division 1",
      "dolphin is already in Division 2",
      `${"x".repeat(30)}… is over 30 characters`,
      "Names can't contain special characters",
    ]);
  });

  it("hold at most 15 teams", () => {
    const names = Array.from({ length: MAX_TEAMS + 1 }, (_, index) => `Team ${index + 1}`);
    const { setup, refused } = addTeams(setupFrom([[]]), 0, names.join("\n"));

    expect(setup.divisions[0]).toEqual(names.slice(0, MAX_TEAMS));
    expect(refused).toEqual(["Team 16 wasn't added: a division can have at most 15 teams"]);
  });

  it("can have a team that a division no longer chosen has, which then loses it", () => {
    const { setup, refused } = addTeams({ ...two, count: 1 }, 0, "crown");

    expect(refused).toEqual([]);
    expect(chosenDivisions({ ...setup, count: 2 })).toEqual([["Anchor", "Bell", "crown"], []]);
  });

  it("let a team be removed, promoted or relegated", () => {
    expect(chosenDivisions(removeTeam(two, 0, "Anchor"))).toEqual([["Bell"], ["Crown"]]);
    expect(chosenDivisions(moveTeam(two, 0, 1, "Anchor"))).toEqual([["Bell"], ["Crown", "Anchor"]]);
  });

  it("take a moved team only if they're the league's and have room", () => {
    const fourteen = Array.from({ length: MAX_TEAMS - 1 }, (_, index) => `Team ${index}`);
    const setup = setupFrom([fourteen, [...fourteen, "Last"]]);

    expect([-1, 0, 1, 2].map((index) => canMoveTo(setup, index))).toEqual([false, true, false, false]);
  });

  it("need two teams each", () => {
    expect(divisionsProblem(two)).toBe("Division 2 needs at least 2 teams");
    expect(divisionsProblem({ ...two, count: 1 })).toBeNull();
    expect(divisionsProblem(setupFrom([[]]))).toBe("Division 1 needs at least 2 teams");
  });
});

describe("the rules", () => {
  it("have points for a draw only when best of is even, kept for when it is again", () => {
    expect([1, 2, 31].map(canDraw)).toEqual([false, true, false]);
    expect(toRules(DEFAULT_RULES)).toEqual({ bestOf: 12, win: 3, draw: 1 });
    expect(toRules({ ...DEFAULT_RULES, bestOf: 11 })).toEqual({ bestOf: 11, win: 3, draw: null });
  });

  it("start from a league's, with the usual points for a draw if it had none", () => {
    expect(rulesFrom({ bestOf: 10, win: 2, draw: 0 })).toEqual({ bestOf: 10, win: 2, draw: 0 });
    expect(rulesFrom({ bestOf: 11, win: 2, draw: null })).toEqual({ bestOf: 11, win: 2, draw: 1 });
  });

  it("never have a draw worth more than a win", () => {
    expect(withWin({ bestOf: 12, win: 3, draw: 3 }, 2)).toEqual({ bestOf: 12, win: 2, draw: 2 });
    expect(withWin({ bestOf: 12, win: 3, draw: 1 }, 4)).toEqual({ bestOf: 12, win: 4, draw: 1 });
  });

  it.each([
    [12, "First to 7. A 6–6 draw is possible."],
    [2, "First to 2. A 1–1 draw is possible."],
    [11, "First to 6. No draws."],
    [1, "First to 1. No draws."],
  ])("say how a best of %i is won", (bestOf, text) => {
    expect(formatText(bestOf)).toBe(text);
  });
});

describe("a season's start", () => {
  // Just after midnight in London, when it's still the day before in UTC.
  const now = new Date("2026-06-04T23:30:00.000Z");

  it("is up to a year either way, by the local date", () => {
    expect(startLimits(now)).toEqual({ min: "2025-06-05", max: "2027-06-05" });
  });

  it.each([
    ["", null],
    ["2025-06-05", null],
    ["2027-06-05", null],
    ["2025-06-04", "Choose a date within a year of today"],
    ["2027-06-06", "Choose a date within a year of today"],
    ["20261-06-05", "Choose a date within a year of today"],
  ])("on %j: %j", (date, problem) => {
    expect(startProblem(date, now)).toBe(problem);
  });
});

it("says why a team can't be renamed", () => {
  expect(renameProblem(" ", [])).toBe("Enter a name");
  expect(renameProblem(` ${"a".repeat(30)} `, [])).toBeNull();
  expect(renameProblem("a".repeat(31), [])).toBe("Names can be at most 30 characters");
  expect(renameProblem("a\tb", [])).toBe("Names can't contain special characters");
  expect(renameProblem(" bell ", ["Crown", "Bell"])).toBe("bell is already in this division");
  expect(renameProblem("Anchor", ["Bell"])).toBeNull();
});

describe("naming the divisions being set up (D52)", () => {
  const two = setupFrom([["Anchor", "Bell"], ["Crown", "Dolphin"]], ["Gold"]);

  it("starts from the last season's, and sends one for each division, if any has one", () => {
    expect(two.names).toEqual(["Gold", "", "", "", ""]);
    expect(chosenNames(two)).toEqual(["Gold", ""]);
    expect(chosenNames(nameDivision(two, 1, " Silver "))).toEqual(["Gold", "Silver"]);
    expect(chosenNames(nameDivision(two, 0, " "))).toBeUndefined();
    // Kept, in case there are more divisions again.
    expect(chosenNames({ ...two, count: 1 })).toBeUndefined();
    expect(chosenNames(setupFrom([[], []]))).toBeUndefined();
  });

  it("uses them to say what's wrong, and checks them too", () => {
    expect(addTeams(two, 1, "bell").refused).toEqual(["bell is already in Gold"]);
    expect(divisionsProblem(removeTeam(two, 0, "Anchor"))).toBe("Gold needs at least 2 teams");
    expect(divisionsProblem(two)).toBeNull();
    expect(divisionsProblem(setupFrom([["Anchor", "Bell"], ["Crown", "Dolphin"]]))).toBeNull();
    expect(divisionsProblem(nameDivision(two, 1, "gold"))).toBe("Two divisions are called gold");
  });
});

describe("each division's format (D53)", () => {
  const twelve = { bestOf: 12, win: 3, draw: 1 };
  const seven = { bestOf: 7, win: 2, draw: null };

  it("is the same for all to begin with, however many there are", () => {
    expect(DEFAULT_FORMAT.isSame).toBe(true);
    expect(chosenRules(DEFAULT_FORMAT, 3)).toEqual([twelve, twelve, twelve]);
    expect(chosenRules(withRules(DEFAULT_FORMAT, 0, { bestOf: 7, win: 2, draw: 1 }), 2)).toEqual([seven, seven]);
  });

  it("is each one's own if they're not the same, and the others are kept if they're made so and back", () => {
    const own = withRules({ ...DEFAULT_FORMAT, isSame: false }, 1, { bestOf: 7, win: 2, draw: 1 });
    expect(chosenRules(own, 3)).toEqual([twelve, seven, twelve]);
    expect(chosenRules({ ...own, isSame: true }, 2)).toEqual([twelve, twelve]);
    expect(chosenRules({ ...own, isSame: false }, 2)).toEqual([twelve, seven]);
    // Changing them while they're the same changes them all.
    expect(chosenRules({ ...withRules({ ...own, isSame: true }, 0, { bestOf: 7, win: 2, draw: 1 }), isSame: false }, 2)).toEqual([seven, seven]);
  });

  it("starts from the last season's, with the first's for any division added", () => {
    const format = formatFrom([seven, twelve]);
    expect(format).toMatchObject({ isSame: false });
    expect(chosenRules(format, 3)).toEqual([seven, twelve, seven]);
    expect(formatFrom([seven, seven]).isSame).toBe(true);
  });

  it.each([{ bestOf: 14 }, { win: 4 }, { draw: 0 }])("isn't the same with %j", (change) => {
    expect(formatFrom([twelve, { ...twelve, ...change }]).isSame).toBe(false);
  });
});
