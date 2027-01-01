import { describe, expect, it } from "vitest";
import type { Registration, Tournament } from "@/lib/tournament";
import {
  drawText,
  drawWaits,
  expectedPlayers,
  lowestMaximum,
  notConfirmed,
  ownNameProblem,
  playerLimits,
  readMaximum,
  registerOffer,
  removalText,
  tooMany,
  withdrawalText,
} from "@/lib/tournament-players";

const many = (count: number) => Array.from({ length: count }, (_, i) => `Player ${i + 1}`);
const person = (name: string) => ({ registrationId: `r-${name}`, name });

const registration = (change: Partial<Registration> = {}): Registration => ({
  isOpen: true,
  maxPlayers: 8,
  placesTaken: 8,
  registered: [],
  isReserveListFull: false,
  yours: null,
  lists: { registered: [], confirmed: [], reserves: [person("Zoe"), person("Yan")] },
  ...change,
});
const groups = (groupCount: number, advancing = 2): NonNullable<Tournament["groupStage"]> => ({ groupCount, advancing, bestOf: 3, groups: [] });
const board = (number: number, paired: boolean) => ({ board: number, paired, pairedAt: null, lastSeenAt: null });

describe("the maximum", () => {
  it("is 4 to 512 for a knockout, and 8 to 48 with groups", () => {
    expect([playerLimits(false), playerLimits(true)]).toEqual([{ fewest: 4, most: 512 }, { fewest: 8, most: 48 }]);
  });

  it.each([
    [32, 0, false, 4],
    [32, 0, true, 8],
    [32, 18, false, 18],
    [32, 18, true, 18],
    // More places taken than there are, which can stay as it is.
    [16, 18, false, 16],
  ])("of %i can't go below the %i places taken (groups: %s): %i", (maxPlayers, placesTaken, hasGroups, lowest) => {
    expect(lowestMaximum({ maxPlayers, placesTaken }, hasGroups)).toBe(lowest);
  });

  it.each([
    ["4", 4],
    [" 32 ", 32],
    ["512", 512],
    ["3", null],
    ["513", null],
    ["", null],
    ["12.5", null],
    ["x12", null],
    ["12x", null],
  ])("typed as %j is %s", (typed, maximum) => {
    expect(readMaximum(typed, 4, 512)).toBe(maximum);
  });

  it("says by how many a selection is over", () => {
    expect([tooMany({ maxPlayers: 8 }, 6, 1), tooMany({ maxPlayers: 8 }, 6, 2), tooMany({ maxPlayers: 8 }, 6, 5)]).toEqual([0, 0, 3]);
  });
});

it("says who had withdrawn when several were confirmed", () => {
  const lists = { registered: [person("Cat")], confirmed: [{ registrationId: null, name: "Dan" }, person("Ann")], reserves: [] };
  expect(notConfirmed([person("Ann"), person("Bob"), person("Dan")], lists)).toEqual(["Bob", "Dan"]);
});

describe("the draw", () => {
  it("waits for 4 players confirmed, or 8 with groups", () => {
    expect(drawWaits({ players: many(3) })).toEqual(["The draw needs at least 4 confirmed players. You have 3."]);
    expect(drawWaits({ players: many(4) })).toEqual([]);
    expect(drawWaits({ players: many(7), groupStage: groups(2), boards: [board(1, true), board(2, true)] })).toEqual([
      "The draw needs at least 8 confirmed players. You have 7.",
    ]);
  });

  it("waits for a board for each group there'd be, and not for one open beyond those", () => {
    const boards = [board(1, true), board(2, false), board(3, false), board(4, false)];
    expect(drawWaits({ players: many(8), groupStage: groups(2), boards })).toEqual(["Pair every board before making the draw. Not paired yet: Board 2."]);
    expect(drawWaits({ players: many(8), groupStage: groups(4), boards })).toEqual([
      "Pair every board before making the draw. Not paired yet: Board 2, Board 3, Board 4.",
    ]);
    expect(drawWaits({ players: [], groupStage: groups(2), boards })).toHaveLength(2);
    // Only whoever runs it is told about the boards.
    expect(drawWaits({ players: many(8), groupStage: groups(2) })).toEqual([]);
    // A knockout's can be paired later.
    expect(drawWaits({ players: many(8), boards })).toEqual([]);
  });

  it("says what it will do, and who it leaves behind", () => {
    const text = (players: number, registered: number, groupStage?: Tournament["groupStage"]) =>
      drawText({ players: many(players), registration: registration({ registered: many(registered) }), ...(groupStage && { groupStage }) });
    expect(text(19, 0)).toBe("19 players will be drawn at random. Players can't be added or removed afterwards.");
    expect(text(19, 1)).toMatch(/ afterwards\. 1 registered player hasn't been confirmed, and won't be in it\.$/);
    expect(text(19, 3)).toMatch(/ afterwards\. 3 registered players haven't been confirmed, and won't be in it\.$/);
    expect(text(8, 0, groups(2))).toBe(
      "8 players will be drawn at random into 2 groups, and the top 2 in each go through. Make it once everyone has arrived: it can't be undone, and players can't be added afterwards.",
    );
    expect(text(24, 0, groups(8, 1))).toMatch(/^24 players will be drawn at random into 8 groups, and the winner of each goes through\./);
    expect(drawText({ players: many(4), registration: null })).toMatch(/^4 players/);
  });
});

describe("removing someone", () => {
  it("gives their place to the first reserve", () => {
    for (const from of ["registered", "confirmed"] as const) {
      expect(removalText(registration(), from, true)).toBe(
        "Their place goes to Zoe, the first reserve. They can register again, but go to the end of the list. We'll email them, unless they've turned that off.",
      );
    }
    expect(removalText(registration(), "confirmed", false)).toBe("Their place goes to Zoe, the first reserve. You can add them again until the draw is made.");
  });

  it("gives it to nobody without a reserve, or with more places taken than there are", () => {
    const text = "They can register again, but go to the end of the list. We'll email them, unless they've turned that off.";
    const empty = { registered: [], confirmed: [], reserves: [] };
    expect(removalText(registration({ lists: empty }), "registered", true)).toBe(text);
    expect(removalText(registration({ lists: null }), "registered", true)).toBe(text);
    expect(removalText(registration({ placesTaken: 9 }), "registered", true)).toBe(text);
  });

  it("takes a reserve off their list, and says if they couldn't come back", () => {
    expect(removalText(registration(), "reserves", true)).toBe("They'll come off the reserve list. They can register again, but go to the end of the list. We'll email them, unless they've turned that off.");
    expect(removalText(registration({ isOpen: false }), "reserves", true)).toBe(
      "They'll come off the reserve list. They can't register again, as registration is closed. You can add them yourself. We'll email them, unless they've turned that off.",
    );
  });
});

it("expects as many as there can be until there are enough with a place", () => {
  expect(expectedPlayers({ playerCount: 3, registration: registration({ maxPlayers: 32 }) })).toBe(32);
  expect(expectedPlayers({ playerCount: 4, registration: registration({ maxPlayers: 32 }) })).toBe(4);
  expect(expectedPlayers({ playerCount: 2, registration: null })).toBe(2);
});

describe("a player's own registration", () => {
  it.each([
    [{ placesTaken: 7 }, "place"],
    [{ placesTaken: 8 }, "reserve"],
    [{ placesTaken: 9 }, "reserve"],
    [{ placesTaken: 8, isReserveListFull: true }, "full"],
    [{ placesTaken: 7, isReserveListFull: true }, "place"],
    [{ placesTaken: 7, isOpen: false }, "closed"],
  ])("with %j, is offered: %s", (change, offer) => {
    expect(registerOffer(registration(change))).toBe(offer);
  });

  it("can't take a name that's taken, or one no player can have", () => {
    const problem = (name: string) => ownNameProblem(name, ["Ann", "Bob"]);
    expect(problem(" ann ")).toBe("Someone in this tournament is already called ann. Try adding an initial.");
    expect(problem("BOB")).toBe("Someone in this tournament is already called BOB. Try adding an initial.");
    expect([problem("Zoe"), problem("Ann B")]).toEqual([null, null]);
    expect(problem("")).toBe("Enter a name");
    expect(problem("x".repeat(25))).toBe("Names can be at most 24 characters");
  });

  it("says what withdrawing costs", () => {
    const text = (change: Partial<Registration>) => withdrawalText(registration({ yours: { state: "registered", name: "Ann" }, ...change }));
    expect(text({ isOpen: false })).toBe("You can't register again, as registration is closed.");
    expect(text({ placesTaken: 7 })).toBe("You can register again while there are places.");
    expect(text({ placesTaken: 8 })).toMatch(/^Your place may go to a reserve\./);
    expect(text({ placesTaken: 7, yours: { state: "reserve", name: "Ann", position: 1, of: 2 } })).toBe("If you come back, you'll go to the end of the reserve list.");
    expect(text({ placesTaken: 7, yours: null })).toBe("You can register again while there are places.");
  });
});
