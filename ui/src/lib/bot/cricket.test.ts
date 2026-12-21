import { describe, expect, it } from "vitest";
import { type Standing, type Thrower, hasWon, newGame, startingStanding, throwDart } from "@/lib/cricket";
import { type Hit, scoreAt, targetLabel } from "./board";
import { botVisitFor, cricketDartOf, throwCricketVisit } from "./bot";
import { CRICKET_BOT_LEVELS, cricketBotLevel, cricketSpreadFor } from "./cricket-levels";
import { simulateCricket } from "./cricket-simulate";
import { chooseCricketTarget } from "./cricket-strategy";
import { mulberry32, seedOf } from "./rng";

const after = (darts: string[], thrower: Thrower = "bot", from: Standing = startingStanding()): Standing =>
  darts.reduce((standing, dart) => throwDart(standing, thrower, dart), from);

/** Where the bot aims, from a standing, as "T20" or "Bull". */
const aimFrom = (standing: Standing) => targetLabel(chooseCricketTarget(standing.bot, standing.player));

const PERFECT = { x: 0, y: 0 };

describe("the cricket bot's strategy", () => {
  it("starts on the treble 20", () => {
    expect(aimFrom(startingStanding())).toBe("T20");
  });

  it("closes its highest open number, the bull last", () => {
    expect(aimFrom(after(["T20", "T19"]))).toBe("T18");
    expect(aimFrom(after(["T20", "T19", "T18", "T17", "T16", "T15"]))).toBe("Bull");
    expect(aimFrom(after(["S20"]))).toBe("T20");
  });

  it("first closes a number the player can score on", () => {
    const playerOn18 = after(["T18"], "player");
    expect(aimFrom(playerOn18)).toBe("T18");
    expect(aimFrom(after(["D25", "S25"], "player"))).toBe("Bull");
    expect(aimFrom(after(["T17", "T16"], "player"))).toBe("T17");
  });

  it("scores when it's behind and can", () => {
    const behind = after(["T20"], "bot", after(["T19", "S19"], "player"));
    expect(behind.player.points).toBe(19);
    expect(aimFrom(behind)).toBe("T20");
    // Its scoring numbers, highest first.
    const behindWithTwo = after(["T19", "T18"], "bot", after(["T17", "T17"], "player"));
    expect(aimFrom(behindWithTwo)).toBe("T19");
  });

  it("doesn't score on a number the player has closed", () => {
    // Behind, but its only closed number is dead: it closes the player's scoring number instead.
    const dead = after(["T20"], "bot", after(["T20", "T19", "S19"], "player"));
    expect(aimFrom(dead)).toBe("T19");
  });

  it("closes when it's level or ahead", () => {
    const level = after(["T20"], "bot");
    expect(aimFrom(level)).toBe("T19");
    const ahead = after(["T20", "T20"], "bot", after(["T19"], "player"));
    expect(ahead.bot.points).toBe(60);
    expect(aimFrom(ahead)).toBe("T19");
  });

  it("scores at the bull when that's all it has", () => {
    const bullOnly = after(["D25", "S25"], "bot", after(["T20", "T20"], "player"));
    expect(bullOnly.player.points).toBe(60);
    expect(aimFrom(bullOnly)).toBe("Bull");
  });

  it("aims somewhere when it has nothing to do", () => {
    expect(aimFrom(after(["T20", "T19", "T18", "T17", "T16", "T15", "D25", "S25"]))).toBe("T20");
  });
});

describe("the cricket bot's darts", () => {
  const hit = (ring: Hit["ring"], number: number) => ({ ring, number }) as Hit;

  it("count 15 to 20 and the bull", () => {
    expect(cricketDartOf(hit("single", 20))).toBe("S20");
    expect(cricketDartOf(hit("double", 15))).toBe("D15");
    expect(cricketDartOf(hit("treble", 17))).toBe("T17");
    expect(cricketDartOf(hit("outerBull", 25))).toBe("S25");
    expect(cricketDartOf(hit("bull", 25))).toBe("D25");
  });

  it("miss everything else", () => {
    expect(cricketDartOf(hit("treble", 14))).toBe("M");
    expect(cricketDartOf(hit("single", 1))).toBe("M");
    expect(cricketDartOf(hit("miss", 0))).toBe("M");
    expect(cricketDartOf(scoreAt({ x: 0, y: -130 }))).toBe("M");
  });

  it("throw three, aimed at what the last left", () => {
    expect(throwCricketVisit(startingStanding(), PERFECT)).toEqual(["T20", "T19", "T18"]);
  });

  it("stop at the dart that wins", () => {
    const nearly = after(["T20", "T19", "T18", "T17", "T16", "T15", "D25"]);
    const visit = throwCricketVisit(nearly, PERFECT);
    expect(visit).toEqual(["D25"]);
    expect(hasWon(throwDart(nearly, "bot", visit[0]!), "bot")).toBe(true);
  });

  it("throw the same visit from the same seed", () => {
    const spread = cricketSpreadFor(1);
    const first = throwCricketVisit(startingStanding(), spread, mulberry32(seedOf("game", 3)));
    expect(throwCricketVisit(startingStanding(), spread, mulberry32(seedOf("game", 3)))).toEqual(first);
  });
});

describe("seeds", () => {
  it("come from the text and the number", () => {
    expect(seedOf("game", 1)).toBe(seedOf("game", 1));
    expect(seedOf("game", 1)).not.toBe(seedOf("game", 2));
    expect(seedOf("game", 1)).not.toBe(seedOf("other", 1));
    expect(Number.isInteger(seedOf("game", 1))).toBe(true);
    expect(seedOf("game", 1)).toBeGreaterThanOrEqual(0);
  });
});

describe("the cricket bot's levels", () => {
  it("are six, by name", () => {
    expect(CRICKET_BOT_LEVELS.map((l) => `${l.level} ${l.label}`)).toEqual([
      "1 Beginner",
      "2 Pub player",
      "3 Club player",
      "4 County",
      "5 Elite amateur",
      "6 Tour card",
    ]);
    expect(cricketBotLevel(3).label).toBe("Club player");
    expect(() => cricketBotLevel(7)).toThrow("No cricket bot level 7");
    expect(cricketSpreadFor(6)).toEqual({ x: 8.6, y: 8.6 * 1.2 });
  });

  it("throw within 0.15 of their target MPR, rising with the level", () => {
    const mprs = CRICKET_BOT_LEVELS.map((level) => {
      const spread = cricketSpreadFor(level.level);
      const { mpr } = simulateCricket(1500, spread, spread, mulberry32(level.level * 7919));
      expect(Math.abs(mpr - level.targetMpr), `level ${level.level}: ${mpr.toFixed(2)}`).toBeLessThan(0.15);
      return mpr;
    });
    expect(mprs).toEqual([...mprs].sort((a, b) => a - b));
  });

  it("beat a weaker level more often than not", () => {
    const stats = simulateCricket(500, cricketSpreadFor(4), cricketSpreadFor(2), mulberry32(1));
    expect(stats.winRate).toBeGreaterThan(0.8);
    expect(stats.unfinished).toBe(0);
    expect(stats.games).toBe(500);
    expect(stats.roundsPerGame).toBeGreaterThan(5);
  });

  it("can run out of rounds", () => {
    const wild = { x: 400, y: 400 };
    expect(simulateCricket(2, wild, wild, mulberry32(1))).toMatchObject({ unfinished: 1, winRate: 0, roundsPerGame: 50 });
  });
});

it("plays both sides' visits through the strategy", () => {
  // A perfect bot against a perfect opponent, the bot throwing first: it wins in three visits, the last of two darts.
  // Its eighth dart closes the bull with a mark to spare, which scores: 22 marks in 8 darts.
  expect(simulateCricket(1, PERFECT, PERFECT, mulberry32(1))).toMatchObject({ winRate: 1, roundsPerGame: 2.5, mpr: (22 / 8) * 3 });
});

describe("botVisitFor", () => {
  const game = { ...newGame("4b8e2f1c-7d3a-4e9b-a5c6-1f2e3d4c5b6a", 6, "bot" as const), visits: [] };

  it("throws the same visit at the same point of the same game, at the game's level", () => {
    const visit = botVisitFor(game);
    expect(visit).toEqual(botVisitFor({ ...game }));
    expect(visit).toEqual(
      throwCricketVisit(startingStanding(), cricketSpreadFor(6), mulberry32(seedOf(game.gameId, 0))),
    );
    expect(visit).toHaveLength(3);
  });

  it("throws differently at the next visit, in another game and at another level", () => {
    // Over a few visits, so a chance match of three darts can't pass it.
    const visits = (g: typeof game) =>
      [0, 1, 2, 3].map((n) => botVisitFor({ ...g, visits: Array.from({ length: n * 2 }, () => ["M", "M", "M"]) }));
    expect(visits({ ...game, gameId: "other" })).not.toEqual(visits(game));
    expect(visits({ ...game, botLevel: 1 })).not.toEqual(visits(game));
    expect(botVisitFor({ ...game, visits: [["M", "M", "M"], ["M", "M", "M"]] })).toEqual(
      throwCricketVisit(startingStanding(), cricketSpreadFor(6), mulberry32(seedOf(game.gameId, 2))),
    );
  });
});
