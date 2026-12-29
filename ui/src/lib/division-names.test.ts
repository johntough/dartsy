import { describe, expect, it } from "vitest";
import { DIVISION_NAME_MAX_LENGTH, divisionName, divisionNamesProblem, listDivisions } from "@/lib/division-names";

describe("what divisions are called (D52)", () => {
  it("is their name, or their number without one", () => {
    expect([1, 2, 3].map((division) => divisionName([" Gold ", " "], division))).toEqual(["Gold", "Division 2", "Division 3"]);
    expect(divisionName(undefined, 1)).toBe("Division 1");
  });

  it("is short in a list, unless any has a name", () => {
    expect(listDivisions(undefined, [2])).toBe("Division 2");
    expect(listDivisions(["Gold", "", ""], [2, 3])).toBe("Divisions 2 and 3");
    expect(listDivisions(["Gold", "Silver", ""], [1, 2, 3])).toBe("Gold, Silver and Division 3");
    expect(listDivisions(["Gold"], [1])).toBe("Gold");
  });

  it.each([
    [["Gold", ""], null],
    [["x".repeat(DIVISION_NAME_MAX_LENGTH), "Silver"], null],
    [["x".repeat(DIVISION_NAME_MAX_LENGTH + 1), "Silver"], "Division names can be at most 20 characters"],
    [["Gold", "a\u0007"], "Names can't contain special characters"],
    [["Gold", "Silver", "gold "], "Two divisions are called gold"],
    [["division 2", ""], "Two divisions are called Division 2"],
    [["Division 1", ""], null],
  ])("%j: %s", (names, problem) => {
    expect(divisionNamesProblem(names)).toBe(problem);
  });
});
