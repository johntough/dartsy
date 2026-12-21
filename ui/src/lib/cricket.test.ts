import { describe, expect, it } from "vitest";
import {
  MAX_ROUNDS,
  TARGETS,
  type CricketGame,
  type Standing,
  type Thrower,
  addBotVisit,
  canThrow,
  canUndo,
  closingOrder,
  cricketRequest,
  dartLabel,
  describeEffect,
  effectOf,
  enterDart,
  formatMpr,
  hasClosedAll,
  hasWon,
  hitOf,
  isBotLevel,
  isClosed,
  isDead,
  isDart,
  isFinished,
  isPossible,
  mprHundredths,
  mprOf,
  newGame,
  opponentOf,
  replay,
  shownDarts,
  standingOf,
  startingStanding,
  targetName,
  throwDart,
  throwerOf,
  toThrow,
  undo,
  winnerOf,
} from "@/lib/cricket";

const MISSES_3 = ["M", "M", "M"];

const gameOf = (visits: string[][], firstThrower: Thrower = "player"): CricketGame => ({
  gameId: "g1",
  botLevel: 3,
  firstThrower,
  visits,
});

/** Throws darts for one player only. */
const after = (darts: string[], thrower: Thrower = "player", from: Standing = startingStanding()): Standing =>
  darts.reduce((standing, dart) => throwDart(standing, thrower, dart), from);

/** Closes everything in 8 darts: trebles 20 to 15, then the bullseye and the outer bull. */
const PERFECT = ["T20", "T19", "T18", "T17", "T16", "T15", "D25", "S25"];
const MISSES = ["M", "M", "M"];

describe("darts", () => {
  it.each(["M", "S15", "D15", "T15", "S20", "D20", "T20", "S19", "T17", "S25", "D25"])("%s is a dart", (dart) => {
    expect(isDart(dart)).toBe(true);
  });

  it.each(["", "m", "T25", "S14", "T21", "S5", "X20", "S20 ", " S20", "S200", "MM", 20, null, undefined, ["M"], ["S20"]])(
    "%j isn't",
    (dart) => {
      expect(isDart(dart)).toBe(false);
    },
  );

  it("make marks: 1, 2 or 3, and 1 or 2 at the bull", () => {
    expect(hitOf("S20")).toEqual({ target: 20, marks: 1 });
    expect(hitOf("D19")).toEqual({ target: 19, marks: 2 });
    expect(hitOf("T15")).toEqual({ target: 15, marks: 3 });
    expect(hitOf("S25")).toEqual({ target: 25, marks: 1 });
    expect(hitOf("D25")).toEqual({ target: 25, marks: 2 });
    expect(hitOf("M")).toBeNull();
  });

  it("name targets", () => {
    expect(TARGETS.map(targetName)).toEqual(["20", "19", "18", "17", "16", "15", "Bull"]);
  });
});

describe("marks and points", () => {
  it("start at nothing", () => {
    const side = startingStanding().player;
    expect(side).toEqual({ marks: { 20: 0, 19: 0, 18: 0, 17: 0, 16: 0, 15: 0, 25: 0 }, points: 0, counted: 0, darts: 0, closedAt: {} });
    expect(startingStanding().bot).toEqual(side);
  });

  it("close a target at 3 marks, from any mix of hits", () => {
    const standing = after(["S20", "D20"]);
    expect(standing.player.marks[20]).toBe(3);
    expect(isClosed(standing.player, 20)).toBe(true);
    expect(isClosed(after(["D20"]).player, 20)).toBe(false);
    expect(standing.player.closedAt).toEqual({ 20: 2 });
  });

  it("score past 3 marks while the other player is open", () => {
    const standing = after(["S20", "T20"]);
    expect(standing.player).toMatchObject({ points: 20, counted: 4, darts: 2, closedAt: { 20: 2 } });
    expect(after(["T25", "D25"].filter(isDart)).player.points).toBe(0);
    expect(after(["D25", "D25"]).player).toMatchObject({ points: 25, counted: 4 });
    expect(after(["T16", "T16"]).player).toMatchObject({ points: 48, counted: 6 });
  });

  it("don't score once the other player has closed the target too", () => {
    const botClosed = after(["T20"], "bot");
    const standing = after(["T20", "T20", "S20"], "player", botClosed);
    expect(standing.player).toMatchObject({ points: 0, counted: 3, darts: 3 });
    expect(standing.bot).toEqual(botClosed.bot);
  });

  it("count closing marks even when the rest can't score", () => {
    const botClosed = after(["T19"], "bot");
    expect(after(["S19", "T19"], "player", botClosed).player).toMatchObject({ marks: { 19: 3 }, points: 0, counted: 3 });
  });

  it("count nothing for a miss, but the dart", () => {
    expect(after(["M"]).player).toMatchObject({ points: 0, counted: 0, darts: 1, closedAt: {} });
  });

  it("note when each target was closed, by the player's own darts", () => {
    const standing = after(["M", "T20", "S19", "D19", "T20"]);
    expect(standing.player.closedAt).toEqual({ 20: 2, 19: 4 });
    expect(closingOrder(standing.player)).toEqual([
      { target: 20, dart: 2 },
      { target: 19, dart: 4 },
    ]);
  });

  it("list the closing order by dart, not by target", () => {
    expect(closingOrder(after(["S25", "D25", "T15", "T20"]).player)).toEqual([
      { target: 25, dart: 2 },
      { target: 15, dart: 3 },
      { target: 20, dart: 4 },
    ]);
  });
});

describe("winning", () => {
  it("needs every target closed", () => {
    const sixClosed = after(PERFECT.slice(0, 6));
    expect(hasClosedAll(sixClosed.player)).toBe(false);
    expect(hasWon(sixClosed, "player")).toBe(false);
    const all = after(PERFECT);
    expect(hasClosedAll(all.player)).toBe(true);
    expect(hasWon(all, "player")).toBe(true);
  });

  it("needs points level or ahead", () => {
    // Level at 0–0 wins (the test above); behind doesn't; ahead does.
    const botAhead = after(["T20", "S20"], "bot");
    expect(hasWon(after(PERFECT, "player", botAhead), "player")).toBe(false);
    const playerAhead = after(["T20", "T20", ...PERFECT.slice(1)]);
    expect(playerAhead.player.points).toBe(60);
    expect(hasWon(playerAhead, "player")).toBe(true);
    expect(hasWon(playerAhead, "bot")).toBe(false);
  });

  it("is the first to do it, in the visits", () => {
    const visits = [PERFECT.slice(0, 3), MISSES, PERFECT.slice(3, 6), MISSES, PERFECT.slice(6)];
    expect(replay("player", visits)).toMatchObject({ winner: "player", dartsAfterWin: false });
    expect(winnerOf(gameOf(visits))).toBe("player");
    expect(isFinished(gameOf(visits))).toBe(true);
    expect(isFinished(gameOf(visits.slice(0, 4)))).toBe(false);
    expect(winnerOf(gameOf(visits.slice(0, 4)))).toBeNull();
  });

  it("can be the bot's", () => {
    const visits = [MISSES, PERFECT.slice(0, 3), MISSES, PERFECT.slice(3, 6), MISSES, PERFECT.slice(6)];
    expect(winnerOf(gameOf(visits))).toBe("bot");
    expect(winnerOf(gameOf(visits.slice(1), "bot"))).toBe("bot");
  });

  it("notices a dart after the win", () => {
    const visits = [PERFECT.slice(0, 3), MISSES, PERFECT.slice(3, 6), MISSES, [...PERFECT.slice(6), "M"]];
    expect(replay("player", visits)).toMatchObject({ winner: "player", dartsAfterWin: true });
    expect(replay("player", [...visits.slice(0, 4), PERFECT.slice(6), MISSES])).toMatchObject({ dartsAfterWin: true });
    // The bot "closing out" after the player has won doesn't make it the winner.
    const botLater = [...visits, PERFECT.slice(0, 3), MISSES, PERFECT.slice(3, 6), MISSES, PERFECT.slice(6)];
    expect(replay("player", botLater)).toMatchObject({ winner: "player", dartsAfterWin: true });
    expect(replay("player", [])).toEqual({ standing: startingStanding(), winner: null, dartsAfterWin: false });
  });
});

describe("turns", () => {
  it("alternate from the first thrower", () => {
    expect(opponentOf("player")).toBe("bot");
    expect(opponentOf("bot")).toBe("player");
    expect([0, 1, 2, 3].map((index) => throwerOf("player", index))).toEqual(["player", "bot", "player", "bot"]);
    expect([0, 1, 2].map((index) => throwerOf("bot", index))).toEqual(["bot", "player", "bot"]);
  });

  it("are the first thrower's to begin with", () => {
    expect(newGame("g1", 3, "bot")).toEqual({ gameId: "g1", botLevel: 3, firstThrower: "bot", visits: [] });
    expect(toThrow(newGame("g1", 3, "bot"))).toBe("bot");
    expect(toThrow(newGame("g1", 3, "player"))).toBe("player");
  });

  it("stay with the thrower until three darts", () => {
    expect(toThrow(gameOf([["S20", "M"]]))).toBe("player");
    expect(toThrow(gameOf([["S20", "M", "M"]]))).toBe("bot");
    expect(toThrow(gameOf([["S20", "M", "M"], MISSES]))).toBe("player");
    expect(toThrow(gameOf([MISSES], "bot"))).toBe("player");
  });
});

describe("entering darts", () => {
  it("adds to the visit in progress, then starts the next", () => {
    let game = newGame("g1", 3, "player");
    for (const dart of ["S20", "M", "T19"]) game = enterDart(game, dart);
    expect(game.visits).toEqual([["S20", "M", "T19"]]);
    game = addBotVisit(game, ["S18", "M", "M"]);
    expect(enterDart(game, "D25").visits).toEqual([["S20", "M", "T19"], ["S18", "M", "M"], ["D25"]]);
  });

  it("refuses a dart that isn't one", () => {
    const game = newGame("g1", 3, "player");
    expect(enterDart(game, "T25")).toBe(game);
  });

  it("refuses a dart on the bot's turn", () => {
    const game = gameOf([MISSES]);
    expect(enterDart(game, "S20")).toBe(game);
    expect(enterDart(gameOf([], "bot"), "S20").visits).toEqual([]);
  });

  it("refuses a dart once the game is won", () => {
    const won = gameOf([PERFECT.slice(0, 3), MISSES, PERFECT.slice(3, 6), MISSES, PERFECT.slice(6)]);
    expect(canThrow(won)).toBe(false);
    expect(enterDart(won, "S20")).toBe(won);
  });

  it("refuses a dart after 50 rounds each", () => {
    const full = gameOf(Array.from({ length: 2 * MAX_ROUNDS }, () => MISSES));
    expect(canThrow(full)).toBe(false);
    expect(enterDart(full, "S20")).toBe(full);
    const lastVisitGoing = gameOf([...Array.from({ length: 2 * MAX_ROUNDS - 1 }, () => MISSES), ["M"]], "bot");
    expect(canThrow(lastVisitGoing)).toBe(true);
    expect(enterDart(lastVisitGoing, "S20").visits.at(-1)).toEqual(["M", "S20"]);
    const lastRoundLeft = gameOf(Array.from({ length: 2 * MAX_ROUNDS - 1 }, () => MISSES), "bot");
    expect(canThrow(lastRoundLeft)).toBe(true);
  });

  it("takes the bot's visit only on its turn", () => {
    const game = gameOf([["S20"]]);
    expect(addBotVisit(game, MISSES)).toBe(game);
    expect(addBotVisit(gameOf([], "bot"), ["T20", "M", "M"]).visits).toEqual([["T20", "M", "M"]]);
    const won = gameOf([MISSES, PERFECT.slice(0, 3), MISSES, PERFECT.slice(3, 6), MISSES, PERFECT.slice(6)]);
    expect(addBotVisit(won, MISSES)).toBe(won);
  });

  it("keeps the bot's visit as given, a copy", () => {
    const darts = ["T20", "M", "M"];
    const game = addBotVisit(gameOf([MISSES]), darts);
    darts[0] = "M";
    expect(game.visits[1]).toEqual(["T20", "M", "M"]);
  });
});

describe("undo", () => {
  it("takes back the player's last dart", () => {
    expect(undo(gameOf([["S20", "M"]])).visits).toEqual([["S20"]]);
    expect(undo(gameOf([["S20"]])).visits).toEqual([]);
    expect(undo(gameOf([MISSES, MISSES, ["S20"]])).visits).toEqual([MISSES, MISSES]);
  });

  it("takes back a whole visit's last dart before the bot throws", () => {
    expect(undo(gameOf([["S20", "M", "T19"]])).visits).toEqual([["S20", "M"]]);
  });

  it("takes back the bot's visit with the player's last dart", () => {
    expect(undo(gameOf([["S20", "M", "T19"], ["T20", "M", "M"]])).visits).toEqual([["S20", "M"]]);
    expect(undo(gameOf([MISSES, ["S20", "M", "M"], ["T19", "M", "S18"]], "bot")).visits).toEqual([MISSES, ["S20", "M"]]);
    expect(undo(gameOf([MISSES, ["S20", "M", "M"], ["T19", "M", "S18"], ["T20", "M", "M"]], "bot")).visits).toEqual([
      MISSES,
      ["S20", "M", "M"],
      ["T19", "M", "S18"],
      ["T20", "M"],
    ]);
  });

  it("has nothing to undo before the player's first dart", () => {
    for (const game of [gameOf([]), gameOf([], "bot"), gameOf([MISSES], "bot")]) {
      expect(canUndo(game)).toBe(false);
      expect(undo(game)).toBe(game);
    }
    expect(canUndo(gameOf([["M"]]))).toBe(true);
    expect(canUndo(gameOf([MISSES, ["M"]], "bot"))).toBe(true);
  });

  it("has nothing to undo once the game is won", () => {
    const won = gameOf([PERFECT.slice(0, 3), MISSES, PERFECT.slice(3, 6), MISSES, PERFECT.slice(6)]);
    expect(canUndo(won)).toBe(false);
    expect(undo(won)).toBe(won);
  });
});

describe("MPR", () => {
  it("is the marks that counted per three darts", () => {
    expect(mprOf(after(PERFECT).player)).toBeCloseTo(21 / 8 * 3);
    expect(formatMpr(mprOf(after(PERFECT).player))).toBe("7.88");
    expect(mprOf(after(["T20", "M", "M", "S20"]).player)).toBe(3);
    expect(mprOf(startingStanding().player)).toBe(0);
    expect(formatMpr(2)).toBe("2.00");
  });

  it("leaves out marks on a dead target", () => {
    const standing = after(["T20", "T20", "T20"], "player", after(["T20"], "bot"));
    expect(mprOf(standing.player)).toBe(3);
  });

  it("is kept in hundredths, rounded", () => {
    expect(mprHundredths(after(PERFECT).player)).toBe(788);
    expect(mprHundredths(after(["T20", "M"]).player)).toBe(450);
    expect(mprHundredths(after(["S20", "M", "M", "M", "M", "M"]).player)).toBe(50);
    expect(mprHundredths(after(["S20", "M", "M", "M", "M", "M", "M"]).player)).toBe(43);
  });

  it("comes from the standing", () => {
    expect(standingOf(gameOf([["T20", "M", "M"], ["S19", "M", "M"]])).bot.marks[19]).toBe(1);
  });
});

describe("a possible game", () => {
  const won = [PERFECT.slice(0, 3), MISSES, PERFECT.slice(3, 6), MISSES, PERFECT.slice(6)];

  it("is one played by the rules", () => {
    expect(isPossible(gameOf(won))).toBe(true);
    expect(isPossible(gameOf([]))).toBe(true);
    expect(isPossible(gameOf([["S20"]]))).toBe(true);
    expect(isPossible(gameOf([MISSES, ["S20"]], "bot"))).toBe(true);
    expect(isPossible(gameOf(Array.from({ length: 2 * MAX_ROUNDS }, () => MISSES)))).toBe(true);
  });

  it.each<[string, Partial<CricketGame>]>([
    ["level 0", { botLevel: 0 }],
    ["level 7", { botLevel: 7 }],
    ["level 2.5", { botLevel: 2.5 }],
    ["an unknown first thrower", { firstThrower: "someone" as Thrower }],
    ["more than 50 rounds each", { visits: Array.from({ length: 2 * MAX_ROUNDS + 1 }, () => MISSES) }],
    ["an empty visit", { visits: [[]] }],
    ["four darts in a visit", { visits: [["M", "M", "M", "M"]] }],
    ["a short visit before the last", { visits: [["M"], MISSES] }],
    ["a dart that isn't one", { visits: [["M", "T25", "M"]] }],
    ["a dart after the win", { visits: [...won.slice(0, 4), [...PERFECT.slice(6), "M"]] }],
  ])("isn't one with %s", (_, change) => {
    expect(isPossible({ ...gameOf([]), ...change })).toBe(false);
  });

  it("has a level from 1 to 6", () => {
    expect([1, 2, 3, 4, 5, 6].every(isBotLevel)).toBe(true);
    expect([0, 7, 1.5, "3", null].some(isBotLevel)).toBe(false);
  });
});

it("sends a copy of the game", () => {
  const game = gameOf([["S20", "M", "M"]]);
  const request = cricketRequest({ ...game, extra: true } as CricketGame);
  expect(request).toEqual({ gameId: "g1", botLevel: 3, firstThrower: "player", visits: [["S20", "M", "M"]] });
  request.visits[0]![0] = "M";
  expect(game.visits[0]![0]).toBe("S20");
});

describe("isDead", () => {
  it("is a target both have closed, and only that", () => {
    const standing = standingOf(gameOf([["T20", "T19", "D18"], ["T20", "S19", "T18"]]));
    expect(isDead(standing, 20)).toBe(true);
    expect(isDead(standing, 19)).toBe(false);
    expect(isDead(standing, 18)).toBe(false);
    expect(isDead(standing, 17)).toBe(false);
  });
});

describe("effectOf", () => {
  const standing = standingOf(gameOf([["T20", "S19", "D18"], ["T17", "M", "M"]]));

  it.each<[string, string, Thrower, object | null]>([
    ["a miss", "M", "player", null],
    ["a first mark", "S16", "player", { target: 16, marksAfter: 1, closes: false, points: 0 }],
    ["a second mark", "S19", "player", { target: 19, marksAfter: 2, closes: false, points: 0 }],
    ["closing, and scoring the rest", "T18", "player", { target: 18, marksAfter: 3, closes: true, points: 36 }],
    ["scoring on a closed number", "D20", "player", { target: 20, marksAfter: 3, closes: false, points: 40 }],
    ["closing with a treble", "T15", "player", { target: 15, marksAfter: 3, closes: true, points: 0 }],
    ["the bullseye", "D25", "player", { target: 25, marksAfter: 2, closes: false, points: 0 }],
    ["the bot scoring on its own closed number", "T17", "bot", { target: 17, marksAfter: 3, closes: false, points: 51 }],
    ["closing what the other has closed: no points", "T17", "player", { target: 17, marksAfter: 3, closes: true, points: 0 }],
  ])("tells what %s would do", (_, dart, thrower, effect) => {
    expect(effectOf(standing, thrower, dart)).toEqual(effect);
  });

  it("counts only the points the dart adds", () => {
    const ahead = standingOf(gameOf([["T20", "D20", "M"], MISSES_3]));
    expect(ahead.player.points).toBe(40);
    expect(effectOf(ahead, "player", "S20")).toEqual({ target: 20, marksAfter: 3, closes: false, points: 20 });
  });

  it("tells that a dart at a dead target does nothing", () => {
    const dead = standingOf(gameOf([["T20", "M", "M"], ["T20", "M", "M"]]));
    expect(effectOf(dead, "player", "T20")).toEqual({ target: 20, marksAfter: 3, closes: false, points: 0 });
  });
});

describe("dartLabel", () => {
  it.each([
    ["T20", "T20"],
    ["S15", "S15"],
    ["S25", "25"],
    ["D25", "Bull"],
    ["M", "Miss"],
  ])("shows %s as %s", (dart, label) => {
    expect(dartLabel(dart)).toBe(label);
  });
});

describe("shownDarts", () => {
  it("is nothing before the first dart", () => {
    expect(shownDarts(gameOf([]))).toBeNull();
  });

  it("is the visit being thrown, whoever's it is", () => {
    expect(shownDarts(gameOf([["T20"]]))).toEqual({ thrower: "player", darts: ["T20"] });
    expect(shownDarts(gameOf([["T20", "M", "M"]]))).toEqual({ thrower: "player", darts: ["T20", "M", "M"] });
    expect(shownDarts(gameOf([["T20", "M", "M"], ["S19", "M", "D17"]]))).toEqual({ thrower: "bot", darts: ["S19", "M", "D17"] });
    expect(shownDarts(gameOf([["S19", "M", "D17"]], "bot"))).toEqual({ thrower: "bot", darts: ["S19", "M", "D17"] });
    expect(shownDarts(gameOf([MISSES_3, ["S18"]], "bot"))).toEqual({ thrower: "player", darts: ["S18"] });
  });
});

describe("describeEffect", () => {
  it.each<[string, { target: 20 | 25; marksAfter: number; closes: boolean; points: number }, string]>([
    ["closing", { target: 20, marksAfter: 3, closes: true, points: 0 }, "Closes 20"],
    ["closing the bull", { target: 25, marksAfter: 3, closes: true, points: 0 }, "Closes Bull"],
    ["closing and scoring", { target: 20, marksAfter: 3, closes: true, points: 20 }, "Closes 20 · +20"],
    ["scoring", { target: 20, marksAfter: 3, closes: false, points: 40 }, "+40 points"],
    ["one mark", { target: 20, marksAfter: 1, closes: false, points: 0 }, "1 of 3 marks"],
    ["two marks", { target: 20, marksAfter: 2, closes: false, points: 0 }, "2 of 3 marks"],
    ["nothing", { target: 20, marksAfter: 3, closes: false, points: 0 }, "No points"],
  ])("says what %s does", (_, effect, words) => {
    expect(describeEffect(effect)).toBe(words);
  });
});
