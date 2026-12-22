import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BOARD_TOKEN_KEY,
  boardNumber,
  boardOf,
  type BoardView,
  createTokenStore,
  matchIndexOf,
  pollMs,
  readBoardView,
  readToken,
  toBoard,
  toScorer,
  withCurrentLeg,
} from "@/lib/board-device";
import { newMatch } from "@/lib/match-requests";
import { applyVisit } from "@/lib/visit";

const TOKEN = "t-1.3.secret";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("createTokenStore", () => {
  let items: Map<string, string>;
  let broken: boolean;
  const storage = () => {
    if (broken) throw new DOMException("Denied", "SecurityError");
    return {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    } as unknown as Storage;
  };
  beforeEach(() => {
    items = new Map();
    broken = false;
  });

  it("keeps the token across page loads until it's cleared", () => {
    const store = createTokenStore(storage);
    expect(store.load()).toBeUndefined();

    store.save(TOKEN);
    expect(items).toEqual(new Map([[BOARD_TOKEN_KEY, TOKEN]]));
    expect(createTokenStore(storage).load()).toBe(TOKEN);

    store.clear(TOKEN);
    expect(store.load()).toBeUndefined();
    expect(items.size).toBe(0);
  });

  it("uses what's stored now, and doesn't clear a newer token from another tab", () => {
    const store = createTokenStore(storage);
    store.save(TOKEN);
    createTokenStore(storage).save("t-2.1.newer");

    store.clear(TOKEN);

    expect(store.load()).toBe("t-2.1.newer");
  });

  it("works until the page closes when storage can't be used", () => {
    broken = true;
    const store = createTokenStore(storage);
    store.save(TOKEN);
    expect(store.load()).toBe(TOKEN);

    store.clear("t-1.3.older");
    expect(store.load()).toBe(TOKEN);
    store.clear(TOKEN);
    expect(store.load()).toBeUndefined();
  });

  it("doesn't fail if a stored token can't be removed", () => {
    const store = createTokenStore(() => ({ ...storage(), removeItem: () => { throw new Error("Denied"); } }) as unknown as Storage);
    store.save(TOKEN);

    expect(() => store.clear(TOKEN)).not.toThrow();
    expect(console.error).toHaveBeenCalledOnce();
  });

  it("never logs the token", () => {
    broken = true;
    const store = createTokenStore(storage);
    store.save(TOKEN);
    store.clear(TOKEN);

    expect(console.error).toHaveBeenCalledOnce();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("secret");
  });
});

describe("a token and a match's ID", () => {
  it("say which board, and which match", () => {
    expect([boardOf(TOKEN), boardNumber(TOKEN), matchIndexOf("t-1:12:7")]).toEqual(["t-1.3", "3", "12"]);
  });

  it("say nothing if they're damaged", () => {
    expect([boardNumber("junk"), matchIndexOf("junk")]).toEqual(["", ""]);
  });
});

const started = (firstThrower: "top" | "bottom") => ({
  ...newMatch("t-1:0:5", { idpSubject: "top", name: "Ann", location: "none" }, { initialScore: 501, legs: 3, player2Name: "Bob", player2Subject: "bottom" }),
  currentLegStarterPlayerSubject: firstThrower,
  currentTurnPlayerSubject: firstThrower,
});

describe("toScorer and toBoard", () => {
  it.each([["top", "user1_subject"], ["bottom", "user2_subject"]] as const)("turn %s into %s and back", (side, player) => {
    const match = toScorer(started(side));

    expect(match).toEqual({ ...started(side), currentLegStarterPlayerSubject: player, currentTurnPlayerSubject: player });
    expect(toBoard(match)).toEqual(started(side));
  });

  it("turn the leg's starter and the next to throw separately", () => {
    const match = applyVisit(toScorer(started("top")), "player1", { kind: "score", score: 60, dartsAtDouble: 0 });

    expect(toBoard(match)).toMatchObject({ currentLegStarterPlayerSubject: "top", currentTurnPlayerSubject: "bottom" });
  });

  it("leave a turn they don't know as it is", () => {
    const odd = { ...started("top"), currentTurnPlayerSubject: "someone" };

    expect([toScorer(odd).currentTurnPlayerSubject, toBoard(odd).currentTurnPlayerSubject]).toEqual(["someone", "someone"]);
  });
});

describe("readBoardView", () => {
  const about = { tournamentName: "Friday Knockout", board: 3, liveViewing: false };
  const match = { matchIndex: 0, top: "Ann", bottom: "Bob", round: "Final", bestOf: 3, startingScore: 501 };

  it.each(["waiting", "allComplete", "closed", "notDrawn"])("reads %s", (state) => {
    expect(readBoardView({ ...about, state })).toEqual({ ...about, state });
  });

  it("reads the next match", () => {
    expect(readBoardView({ ...about, state: "next", match })).toEqual({ ...about, state: "next", match });
  });

  it("reads a live match as the scorer carries on with it", () => {
    const stored = started("bottom");
    // As stored by the server, which has 0 for no best leg.
    stored.initiatorUserMatchState.bestLeg = 0;

    expect(readBoardView({ ...about, state: "live", match, matchState: stored })).toMatchObject({
      state: "live",
      matchState: { currentTurnPlayerSubject: "user2_subject", initiatorUserMatchState: { name: "Ann", bestLeg: null } },
    });
  });

  it("reads a live match with the leg under way played onto it, and the last send the board kept (tournament-live-viewing, D18)", () => {
    const currentLeg = { starter: "bottom", visits: { top: [{ score: 45, dartsAtDouble: 0 }], bottom: [{ score: 100, dartsAtDouble: 0 }, { score: 60, dartsAtDouble: 0 }] }, seq: 7 };
    const view = readBoardView({ ...about, liveViewing: true, state: "live", match, matchState: started("bottom"), currentLeg });

    expect(view).toMatchObject({ state: "live", seq: 7 });
    expect(view).not.toHaveProperty("currentLeg");
    const { matchState } = view as Extract<BoardView, { state: "live" }>;
    expect(matchState.challengedUserMatchState.scores.map(({ roundScore }) => roundScore)).toEqual([100, 60]);
    expect(matchState.initiatorUserMatchState.scores.map(({ roundScore }) => roundScore)).toEqual([45]);
    // Bob threw first and has had two visits to Ann's one: Ann's turn.
    expect(matchState.currentTurnPlayerSubject).toBe("user1_subject");
    // Without one, the match as of its last leg, and nothing kept.
    expect(readBoardView({ ...about, state: "live", match, matchState: started("bottom") })).toMatchObject({ seq: 0, matchState: { challengedUserMatchState: { scores: [] } } });
    expect(() => readBoardView({ ...about, state: "live", match, matchState: started("bottom"), currentLeg: { ...currentLeg, seq: "7" } })).toThrow();
  });

  it("reads whether its visits are sent for viewers (tournament-live-viewing, D4)", () => {
    expect(readBoardView({ ...about, liveViewing: true, state: "waiting" })).toMatchObject({ liveViewing: true });
  });

  it.each([
    { ...about, state: "next" },
    { ...about, state: "live", match },
    { ...about, state: "new" },
    { tournamentName: "Friday Knockout", board: 3, state: "waiting" },
    undefined,
  ])("refuses %o", (body) => {
    expect(() => readBoardView(body)).toThrow();
  });
});

describe("withCurrentLeg (tournament-live-viewing, D13, D18)", () => {
  const visit = (score: number, dartsAtDouble = 0) => ({ score, dartsAtDouble });
  const scorer = (firstThrower: "top" | "bottom") => toScorer(started(firstThrower));

  it("plays each side's visits in turn, from the one who threw first, as the scorer would have", () => {
    const leg = { starter: "top" as const, visits: { top: [visit(60), visit(100, 0)], bottom: [visit(41)] } };
    let byHand = scorer("top");
    byHand = applyVisit(byHand, "player1", { kind: "score", score: 60, dartsAtDouble: 0 });
    byHand = applyVisit(byHand, "player2", { kind: "score", score: 41, dartsAtDouble: 0 });
    byHand = applyVisit(byHand, "player1", { kind: "score", score: 100, dartsAtDouble: 0 });

    expect(withCurrentLeg(scorer("top"), leg)).toEqual(byHand);
    expect(withCurrentLeg(scorer("top"), { starter: "top", visits: { top: [], bottom: [] } })).toEqual(scorer("top"));
  });

  it("keeps each visit's darts at a double", () => {
    const match = { ...scorer("bottom"), initialStartingScore: 101 };
    const played = withCurrentLeg(match, { starter: "bottom", visits: { top: [], bottom: [visit(99, 2)] } });
    expect(played.challengedUserMatchState.scores).toMatchObject([{ roundScore: 99, dartsAtDouble: 2 }]);
  });

  it("leaves out a leg whose first thrower isn't the match's: it's from another point of it", () => {
    expect(withCurrentLeg(scorer("top"), { starter: "bottom", visits: { top: [], bottom: [visit(60)] } })).toEqual(scorer("top"));
    expect(withCurrentLeg(scorer("bottom"), { starter: "top", visits: { top: [visit(60)], bottom: [] } })).toEqual(scorer("bottom"));
  });
});

describe("readToken", () => {
  it("reads the token, and refuses a body without one", () => {
    expect(readToken({ token: TOKEN })).toBe(TOKEN);
    for (const body of [{}, { token: "" }]) expect(() => readToken(body)).toThrow();
  });
});

describe("pollMs", () => {
  it("is 10 seconds, or a minute before the draw", () => {
    const view = (state: "waiting" | "notDrawn"): BoardView => ({ tournamentName: "T", board: 1, liveViewing: false, state });

    expect([pollMs(undefined), pollMs(view("waiting")), pollMs(view("notDrawn"))]).toEqual([10_000, 10_000, 60_000]);
  });
});
