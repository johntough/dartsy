import { describe, expect, it } from "vitest";
import { addNames, alphabetical, byName, nameProblem } from "@/lib/tournament-names";

const many = (count: number) => Array.from({ length: count }, (_, i) => `Player ${i + 1}`);

describe("nameProblem", () => {
  it("accepts a new name of 1 to 24 printable characters", () => {
    expect(nameProblem("A", [])).toBeNull();
    expect(nameProblem("x".repeat(24), [])).toBeNull();
    expect(nameProblem("  Ann  ", ["Bob"])).toBeNull();
    expect(nameProblem("Byers", [])).toBeNull();
  });

  it.each([
    ["", [], "Enter a name"],
    ["   ", [], "Enter a name"],
    ["x".repeat(25), [], "Names can be at most 24 characters"],
    ["An\u0000n", [], "Names can't contain special characters"],
    ["An​n", [], "Names can't contain special characters"],
    ["Bye", [], '"Bye" is kept for empty slots in the draw'],
    [" BYE ", [], '"Bye" is kept for empty slots in the draw'],
    ["ann", ["Bob", "Ann"], "ann is already in the list"],
    [" Ann ", ["ANN"], "Ann is already in the list"],
  ])("refuses %j with %j already in: %s", (name, others, problem) => {
    expect(nameProblem(name, others)).toBe(problem);
  });

  it("refuses a name past a lower maximum, as groups have", () => {
    expect(nameProblem("Cat", ["Ann", "Bob"], 2)).toBe("This tournament can have at most 2 players");
    expect(nameProblem("Cat", ["Ann", "Bob"], 3)).toBeNull();
    expect(addNames(["Ann"], "Bob\nCat", 2)).toEqual({ names: ["Ann", "Bob"], refused: [{ name: "Cat", problem: "This tournament can have at most 2 players" }] });
  });

  it("refuses someone who has registered, who's confirmed instead, whatever room there is", () => {
    expect(nameProblem("ann ", ["Bob"], 8, ["Cat", "Ann"])).toBe("ann has registered: confirm them instead");
    expect(nameProblem("Ann", ["Ann"], 8, ["Ann"])).toBe("Ann is already in the list");
    expect(nameProblem("Dan", ["Bob"], 2, ["Cat", "Ann"])).toBeNull();
    expect(addNames(["Bob"], "Ann\nDan", 8, ["Ann"])).toEqual({ names: ["Bob", "Dan"], refused: [{ name: "Ann", problem: "Ann has registered: confirm them instead" }] });
  });

  it("refuses a name once there are 512 players, but not at 511", () => {
    expect(nameProblem("New", many(511))).toBeNull();
    expect(nameProblem("New", many(512))).toBe("A tournament can have at most 512 players");
  });

  it("counts a name of 24 characters after trimming", () => {
    expect(nameProblem(` ${"x".repeat(24)} `, [])).toBeNull();
  });
});

describe("alphabetical", () => {
  it("sorts a copy from A to Z, ignoring case and accents, and numbers by size", () => {
    const names = ["bob", "Player 10", "Émile", "Ann", "Player 9", "Fay", "Dan"];

    expect(alphabetical(names)).toEqual(["Ann", "bob", "Dan", "Émile", "Fay", "Player 9", "Player 10"]);
    expect(names[0]).toBe("bob");
  });

  it("sorts people by name in the same order", () => {
    expect([{ name: "bob" }, { name: "Ann" }].toSorted(byName)).toEqual([{ name: "Ann" }, { name: "bob" }]);
  });
});

describe("addNames", () => {
  it("adds one name, trimmed", () => {
    expect(addNames(["Ann"], "  Bob ")).toEqual({ names: ["Ann", "Bob"], refused: [] });
  });

  it("adds each line of a pasted list, skipping blank lines, from Windows, Mac or a spreadsheet's cells", () => {
    expect(addNames([], "Ann\r\nBob\n\n  \nCat\tDan")).toEqual({ names: ["Ann", "Bob", "Cat", "Dan"], refused: [] });
  });

  it("refuses names that can't be added, and adds the rest, including a duplicate within the paste", () => {
    expect(addNames(["Ann"], "ann\nBob\nbob\nBye")).toEqual({
      names: ["Ann", "Bob"],
      refused: [
        { name: "ann", problem: "ann is already in the list" },
        { name: "bob", problem: "bob is already in the list" },
        { name: "Bye", problem: '"Bye" is kept for empty slots in the draw' },
      ],
    });
  });

  it("adds nothing for nothing typed, and leaves the list given alone", () => {
    const names = ["Ann"];
    expect(addNames(names, " \n ")).toEqual({ names: ["Ann"], refused: [] });
    addNames(names, "Bob");
    expect(names).toEqual(["Ann"]);
  });
});
