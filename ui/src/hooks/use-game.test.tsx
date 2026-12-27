import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useGame } from "@/hooks/use-game";
import { newMatch } from "@/lib/match-requests";
import { LEGACY_MATCH_ID_KEY, MATCH_STORAGE_KEY, readStoredMatch, storedMatchEntry } from "@/lib/match-storage";
import type { MatchData } from "@/lib/types";
import { applyVisit } from "@/lib/visit";
import { ALICE, amplifyAuthModule, api, hub, resetFakes, session, toasts } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);

/*
 * The match as the user plays it, through the hook's own handlers, against a fake match-engine (src/test/fakes.ts) and
 * the real localStorage. Spec: browser-match-state-and-leg-end-saves, play-against-bot.
 */

type Game = { current: ReturnType<typeof useGame> };

const LOCAL = { player1Name: "Alice", player2Name: "Bob", player2Subject: "user2_subject", initialScore: 301, legs: 3 };

beforeEach(() => {
  resetFakes();
});

/** The hook, signed in as Alice, once anything stored has been restored. */
async function signIn(): Promise<Game> {
  const { result } = renderHook(() => useGame());
  act(() => {
    result.current.setProfile(ALICE);
    result.current.setIsLoggedIn(true);
  });
  // The restore: a server request when something is stored, then a save if one is owed.
  await act(async () => {});
  await act(async () => {});
  return result;
}

async function start(game: Game, config: Partial<typeof LOCAL> = {}): Promise<boolean> {
  let started = false;
  await act(async () => {
    started = await game.current.handleSetupComplete({ ...LOCAL, ...config });
  });
  return started;
}

/** Types a score on the keypad and enters it. */
function enter(game: Game, score: number): void {
  for (const digit of String(score)) act(() => game.current.handleNumberPress(digit));
  act(() => game.current.handleSubmit());
}

/** Answers "How many darts missed at a double?". */
function missed(game: Game, darts: number): void {
  expect(game.current.isDoublesQuestionOpen).toBe(true);
  act(() => game.current.handleDoublesMissedSelected(darts));
}

async function checkout(game: Game, score: number, darts: number): Promise<void> {
  enter(game, score);
  expect(game.current.isCheckoutPending).toBe(true);
  await act(async () => game.current.handleCheckoutDartsSelected(darts));
}

/** Plays a 301 leg that `winner` wins in 6 darts (180, 121 on 3 darts); the other player scores 60s. */
async function winLeg(game: Game, winner: "player1" | "player2"): Promise<void> {
  if (game.current.currentPlayer !== winner) enter(game, 60);
  enter(game, 180);
  enter(game, 60);
  await checkout(game, 121, 3);
}

const stored = () => readStoredMatch(localStorage.getItem(MATCH_STORAGE_KEY), ALICE.idpSubject);

/** A match in progress with a visit each, as the browser would have stored it. */
function midLeg(change: (match: MatchData) => MatchData = (m) => m): MatchData {
  let match = newMatch("m1", ALICE, { initialScore: 301, legs: 3, player2Name: "Bob", player2Subject: "user2_subject" });
  match = applyVisit(match, "player1", { kind: "score", score: 100, dartsAtDouble: 0 });
  match = applyVisit(match, "player2", { kind: "score", score: 45, dartsAtDouble: 0 });
  return change(match);
}

describe("starting a match", () => {
  it("creates it on the server, then starts and stores it", async () => {
    const game = await signIn();

    expect(await start(game)).toBe(true);

    expect(api.requests.at(-1)).toMatchObject({
      method: "POST",
      path: "/match/local/configure",
      body: { initiatorUserSubject: "sub-alice", challengedUserName: "Bob", initialStartingScore: 301, totalLegs: 3 },
    });
    expect(game.current).toMatchObject({
      isGameStarted: true,
      scores: { player1: 301, player2: 301 },
      currentPlayer: "player1",
      player1Name: "Alice",
      player2Name: "Bob",
      isBotMatch: false,
    });
    expect(stored()).toMatchObject({ savedLegs: 0, match: { matchId: "m1", matchStatus: "IN_PROGRESS" } });
  });

  it.each([500, 401, "network"] as const)("doesn't start when the server can't create it (%s)", async (failure) => {
    const game = await signIn();
    api.fail("POST", /configure/, failure);

    expect(await start(game)).toBe(false);

    expect(game.current.isGameStarted).toBe(false);
    expect(stored()).toBeUndefined();
    expect(toasts.at(-1)?.title).toBe("Couldn't Start Match");
  });

  it("first sends a finished match's unsaved result, and doesn't start until it's saved", async () => {
    const game = await signIn();
    await start(game, { legs: 1 });
    api.fail("PUT", /updateState/, 500);
    await winLeg(game, "player1");
    act(() => game.current.startNewMatch());
    expect(stored()?.match.matchStatus).toBe("COMPLETED");

    api.fail("PUT", /updateState/, 500);
    expect(await start(game)).toBe(false);
    expect(toasts.at(-1)?.title).toBe("Couldn't Save Last Match");
    expect(api.requests.filter((r) => r.path.endsWith("configure"))).toHaveLength(1);

    api.nextMatchId = "m2";
    expect(await start(game)).toBe(true);
    expect(api.matches.get("m1")?.matchStatus).toBe("COMPLETED");
    expect(stored()?.match.matchId).toBe("m2");
  });

  it("starts with an empty keypad, whatever was typed but not entered when the last match was ended", async () => {
    const game = await signIn();
    await start(game);
    for (const digit of "45") act(() => game.current.handleNumberPress(digit));
    expect(game.current.inputValue).toBe("45");
    act(() => game.current.startNewMatch());

    await start(game);

    expect(game.current.inputValue).toBe("");
    act(() => game.current.handleSubmit());
    expect(game.current.legHistory).toEqual({ player1: [], player2: [] });
  });

  it("doesn't carry over a checkout still waiting for its darts when the last match was ended", async () => {
    const game = await signIn();
    await start(game);
    enter(game, 180);
    enter(game, 60);
    enter(game, 121);
    expect(game.current.isCheckoutPending).toBe(true);
    act(() => game.current.startNewMatch());

    await start(game);

    expect(game.current).toMatchObject({ isCheckoutPending: false, inputValue: "" });
  });
});

describe("entering scores", () => {
  it("scores a visit and passes the throw, storing it in the browser but not saving it to the server", async () => {
    const game = await signIn();
    await start(game);

    enter(game, 180);

    expect(game.current).toMatchObject({ scores: { player1: 121, player2: 301 }, currentPlayer: "player2", inputValue: "" });
    expect(game.current.legHistory.player1.map((v) => v.roundScore)).toEqual([180]);
    expect(stored()?.match.initiatorUserMatchState.scores).toHaveLength(1);
    expect(api.saves()).toEqual([]);
  });

  it("edits the typed score, refuses more than 180, and ignores Enter with nothing typed", async () => {
    const game = await signIn();
    await start(game);

    act(() => game.current.handleSubmit());
    for (const digit of "181") act(() => game.current.handleNumberPress(digit));
    expect(game.current.inputValue).toBe("18");
    expect(toasts.at(-1)?.title).toBe("Invalid Score");
    act(() => game.current.handleDelete());
    expect(game.current.inputValue).toBe("1");
    expect(game.current.legHistory.player1).toEqual([]);
  });

  it.each([
    ["below 0", 302],
    ["on 1", 300],
  ])("busts %s: no score, and the throw passes", async (_, score) => {
    const game = await signIn();
    await start(game);
    enter(game, 180);
    enter(game, 60);

    enter(game, score - 180);
    // From 121, a bust may have had a dart at the bull (T20, S11, then the bull missed).
    expect(game.current.doublesMissedOptions).toEqual([0, 1]);
    missed(game, 1);

    expect(game.current.scores.player1).toBe(121);
    expect(game.current.legHistory.player1.at(-1)?.dartsAtDouble).toBe(1);
    expect(game.current.legHistory.player1.at(-1)?.roundScore).toBe(0);
    expect(game.current.currentPlayer).toBe("player2");
    expect(toasts.at(-1)).toMatchObject({ title: "Bust!", description: "Your score remains at 121." });
  });

  it("refuses a checkout from a score that can't be finished in one visit, as a bust", async () => {
    const game = await signIn();
    await start(game);
    enter(game, 132); // 169 left: a bogey number
    enter(game, 60);

    enter(game, 169);

    expect(game.current.isCheckoutPending).toBe(false);
    expect(game.current.scores.player1).toBe(169);
    expect(toasts.at(-1)).toMatchObject({ title: "Invalid Checkout", description: "You cannot checkout on a score of 169." });
  });

  it("asks for the darts used on a checkout, and leaves the score as it was if that's cancelled", async () => {
    const game = await signIn();
    await start(game);
    enter(game, 180);
    enter(game, 60);

    enter(game, 121);
    expect(game.current).toMatchObject({ isCheckoutPending: true, checkoutScore: 121 });
    enter(game, 20); // nothing else can be entered meanwhile
    expect(game.current.legHistory.player1).toHaveLength(1);

    act(() => game.current.cancelCheckout());
    expect(game.current).toMatchObject({ isCheckoutPending: false, currentPlayer: "player1", scores: { player1: 121 } });
  });

  it("shows the match and leg averages", async () => {
    const game = await signIn();
    await start(game);
    expect(game.current.matchAverages).toEqual({ player1: 0, player2: 0 });

    enter(game, 180);
    enter(game, 60);
    enter(game, 60);

    expect(game.current.matchAverages).toEqual({ player1: 120, player2: 60 });
    expect(game.current.legAverages).toEqual({ player1: 120, player2: 60 });
    act(() => game.current.toggleShowAverage());
    expect(game.current.showAverage).toBe(true);
  });
});

describe("choosing who throws first", () => {
  it("lets either player throw first until the first visit, then not", async () => {
    const game = await signIn();
    await start(game);
    expect(game.current).toMatchObject({ canChooseFirstThrower: true, currentPlayer: "player1", legStarter: "player1" });

    act(() => game.current.handleNumberPress("6"));
    act(() => game.current.chooseFirstThrower("player2"));
    expect(game.current).toMatchObject({ currentPlayer: "player2", legStarter: "player2", inputValue: "" });
    expect(stored()?.match.currentLegStarterPlayerSubject).toBe("user2_subject");

    enter(game, 60);
    expect(game.current.canChooseFirstThrower).toBe(false);
    act(() => game.current.chooseFirstThrower("player1"));
    expect(game.current).toMatchObject({ currentPlayer: "player1", legStarter: "player2" });
  });

  it("passes the first throw of the next leg to the other player as usual", async () => {
    const game = await signIn();
    await start(game);
    act(() => game.current.chooseFirstThrower("player2"));
    await winLeg(game, "player2");

    expect(game.current).toMatchObject({ legStarter: "player1", currentPlayer: "player1", canChooseFirstThrower: false });
  });
});

describe("winning legs and the match", () => {
  it("wins a leg: saves it to the server, and starts the next leg with the other player throwing first", async () => {
    const game = await signIn();
    await start(game);

    await winLeg(game, "player1");

    await waitFor(() => expect(stored()?.savedLegs).toBe(1));
    expect(api.saves()).toHaveLength(1);
    expect(api.saves()[0].initiatorUserMatchState).toMatchObject({ legsWon: 1, bestLeg: 6, highestCheckout: 121 });
    expect(game.current).toMatchObject({
      scores: { player1: 301, player2: 301 },
      legStarter: "player2",
      currentPlayer: "player2",
      gameConfig: { legsWon: { player1: 1, player2: 0 } },
    });
    expect(game.current.legHistory).toEqual({ player1: [], player2: [] });
  });

  it("wins the match: the final save, the winner's dialog, then the stats, then a new match", async () => {
    const game = await signIn();
    await start(game);

    await winLeg(game, "player1");
    await winLeg(game, "player1");

    expect(game.current).toMatchObject({ matchWinner: "player1", isMatchWinnerDialogOpen: true });
    await waitFor(() => expect(api.matches.get("m1")?.matchStatus).toBe("COMPLETED"));
    // The final save was accepted, so nothing is kept: not even when the save finished before the next render (it
    // does here, the fake server answering at once), which once stored the match again, owing its save a second time.
    await waitFor(() => expect(localStorage.getItem(MATCH_STORAGE_KEY)).toBeNull());
    expect(api.saves()).toHaveLength(2);
    // No more visits once the match is won (the last leg's stay on show).
    const lastLeg = game.current.legHistory;
    enter(game, 60);
    expect(game.current.legHistory).toEqual(lastLeg);

    act(() => game.current.acknowledgeMatchWin());
    expect(game.current).toMatchObject({ isMatchWinnerDialogOpen: false, isStatsVisible: true });

    act(() => game.current.startNewMatch());
    expect(game.current).toMatchObject({ isGameStarted: false, gameConfig: null, matchWinner: null, isStatsVisible: false });
    expect(localStorage.getItem(MATCH_STORAGE_KEY)).toBeNull();
  });

  it("forgets a match the user ends before it's finished", async () => {
    const game = await signIn();
    await start(game);
    enter(game, 60);

    act(() => game.current.startNewMatch());

    expect(game.current.isGameStarted).toBe(false);
    expect(localStorage.getItem(MATCH_STORAGE_KEY)).toBeNull();
  });
});

describe("saving to the server", () => {
  it.each([500, 401, "network"] as const)("keeps a leg the server didn't save (%s), and sends it when back online", async (failure) => {
    const game = await signIn();
    await start(game);
    api.fail("PUT", /updateState/, failure);

    await winLeg(game, "player1");
    await waitFor(() => expect(api.saves()).toHaveLength(1));
    expect(stored()?.savedLegs).toBe(0);

    await act(async () => window.dispatchEvent(new Event("online")));

    await waitFor(() => expect(stored()?.savedLegs).toBe(1));
    expect(api.matches.get("m1")?.initiatorUserMatchState.legsWon).toBe(1);
  });

  it("doesn't send again a leg the server rejected (retrying can't help)", async () => {
    const game = await signIn();
    await start(game);
    api.fail("PUT", /updateState/, 409);

    await winLeg(game, "player1");
    await waitFor(() => expect(stored()?.savedLegs).toBe(1));

    await act(async () => window.dispatchEvent(new Event("online")));
    expect(api.saves()).toHaveLength(1);
  });

  it("sends a leg finished while the last one was being saved, once that save is done", async () => {
    const game = await signIn();
    await start(game);
    const release = api.hold("PUT", /updateState/);

    await winLeg(game, "player1");
    await winLeg(game, "player2");
    expect(api.saves()).toHaveLength(1);

    await act(async () => release());

    await waitFor(() => expect(stored()?.savedLegs).toBe(2));
    expect(api.saves()).toHaveLength(2);
    expect(api.matches.get("m1")?.challengedUserMatchState.legsWon).toBe(1);
  });

  it("keeps playing, and saving each leg, when the browser's storage can't be used", async () => {
    const denied = () => {
      throw new DOMException("Denied", "SecurityError");
    };
    vi.spyOn(window, "localStorage", "get").mockReturnValue({
      getItem: denied, setItem: denied, removeItem: denied, clear: denied, key: denied, length: 0,
    });
    const game = await signIn();
    await start(game);

    await winLeg(game, "player1");

    expect(game.current.gameConfig?.legsWon.player1).toBe(1);
    await waitFor(() => expect(api.saves()).toHaveLength(1));
  });
});

describe("restoring after a refresh", () => {
  const store = (match: MatchData, savedLegs = 0, owner = ALICE.idpSubject) =>
    localStorage.setItem(MATCH_STORAGE_KEY, JSON.stringify(storedMatchEntry(match, owner, savedLegs)));

  it("carries on from the browser's copy when it's further on than the server's", async () => {
    api.matches.set("m1", newMatch("m1", ALICE, { ...LOCAL }));
    store(midLeg());

    const game = await signIn();

    await waitFor(() => expect(game.current.isGameStarted).toBe(true));
    expect(game.current).toMatchObject({ scores: { player1: 201, player2: 256 }, currentPlayer: "player1" });
    expect(api.requests.map((r) => `${r.method} ${r.path}`)).toEqual(["GET /match/restore/m1"]);
  });

  it.each([500, "network"] as const)("carries on from the browser's copy when the server can't be asked (%s)", async (failure) => {
    api.fail("GET", /restore/, failure);
    store(midLeg());

    const game = await signIn();

    await waitFor(() => expect(game.current.isGameStarted).toBe(true));
    expect(game.current.scores.player1).toBe(201);
  });

  it("takes the server's copy when it's further on", async () => {
    const server = midLeg((m) => applyVisit(m, "player1", { kind: "score", score: 60, dartsAtDouble: 0 }));
    api.matches.set("m1", server);
    store(midLeg());

    const game = await signIn();

    await waitFor(() => expect(game.current.scores.player1).toBe(141));
    expect(stored()?.match).toEqual(server);
  });

  it("sends a finished leg the server hasn't saved", async () => {
    const legWon = midLeg((m) => applyVisit(m, "player1", { kind: "checkout", score: 201, darts: 3, dartsAtDouble: 1 }));
    api.matches.set("m1", midLeg());
    store(legWon);

    const game = await signIn();

    await waitFor(() => expect(stored()?.savedLegs).toBe(1));
    // The leg just won is over: the next starts at the full score.
    expect(game.current.scores).toEqual({ player1: 301, player2: 301 });
    expect(api.matches.get("m1")?.initiatorUserMatchState.legsWon).toBe(1);
  });

  it("discards a match the server no longer has", async () => {
    store(midLeg());

    const game = await signIn();

    await waitFor(() => expect(localStorage.getItem(MATCH_STORAGE_KEY)).toBeNull());
    expect(game.current.isGameStarted).toBe(false);
  });

  it("discards a match the server has as finished (on another device)", async () => {
    api.matches.set("m1", { ...midLeg(), initiatorUserMatchState: { ...midLeg().initiatorUserMatchState, legsWon: 2 }, matchStatus: "COMPLETED" });
    store(midLeg());

    const game = await signIn();

    await waitFor(() => expect(localStorage.getItem(MATCH_STORAGE_KEY)).toBeNull());
    expect(game.current.isGameStarted).toBe(false);
  });

  it("doesn't show a completed match again, but sends its final save", async () => {
    const completed: MatchData = {
      ...midLeg((m) => applyVisit(m, "player1", { kind: "checkout", score: 201, darts: 3, dartsAtDouble: 1 })),
      totalLegs: 1,
      matchStatus: "COMPLETED",
    };
    store(completed);

    const game = await signIn();

    await waitFor(() => expect(localStorage.getItem(MATCH_STORAGE_KEY)).toBeNull());
    expect(api.matches.get("m1")?.matchStatus).toBe("COMPLETED");
    expect(game.current.isGameStarted).toBe(false);
  });

  it("discards another user's match, and the old match ID key", async () => {
    store(midLeg(), 0, "sub-bob");
    localStorage.setItem(LEGACY_MATCH_ID_KEY, "m0");

    const game = await signIn();

    expect(localStorage.getItem(MATCH_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(LEGACY_MATCH_ID_KEY)).toBeNull();
    expect(api.requests).toEqual([]);
    expect(game.current.isGameStarted).toBe(false);
  });
});

describe("correcting a visit", () => {
  it("replaces the score of a visit selected in the history", async () => {
    const game = await signIn();
    await start(game);
    enter(game, 100);
    enter(game, 60);

    act(() => game.current.toggleEdit("player1", 0));
    expect(game.current.editTarget).toEqual({ player: "player1", row: 0 });
    enter(game, 140);

    expect(game.current.editTarget).toBeNull();
    expect(game.current.scores.player1).toBe(161);
    expect(game.current.currentPlayer).toBe("player1");
  });

  it("stops correcting when the same visit is selected again", async () => {
    const game = await signIn();
    await start(game);
    enter(game, 100);

    act(() => game.current.toggleEdit("player1", 0));
    act(() => game.current.toggleEdit("player1", 0));

    expect(game.current.editTarget).toBeNull();
  });

  // 501: 120, 180, 141 leaves 60. A bigger first visit would have the third, entered as a score, reach 0 or 1.
  it.each([
    [180, "That would finish the leg after 9 darts."],
    [179, "That would leave 1 after 9 darts, which isn't possible."],
  ])("refuses a correction to %i: %s", async (score, description) => {
    const game = await signIn();
    await start(game, { initialScore: 501 });
    for (const visit of [120, 180, 141]) {
      enter(game, visit);
      enter(game, 0);
    }

    act(() => game.current.toggleEdit("player1", 0));
    enter(game, score);

    expect(toasts.at(-1)).toMatchObject({ title: "Can't change that score", description });
    expect(game.current.isCheckoutPending).toBe(false);
    expect(game.current.editTarget).toEqual({ player: "player1", row: 0 });
    expect(game.current.scores.player1).toBe(60);
  });
});

describe("correcting a visit to the checkout", () => {
  /** 301: Alice 180 (121 left), Bob 60, Alice's 121 checkout entered as 100 (21 left), then Bob 45. */
  async function missedCheckout(): Promise<Game> {
    const game = await signIn();
    await start(game);
    enter(game, 180);
    enter(game, 60);
    enter(game, 100);
    // From 121, leaving 21: a dart may have been thrown with 40 left.
    missed(game, 0);
    enter(game, 45);
    return game;
  }

  it("asks for the darts, then wins the leg with it, discarding the opponent's visit after it", async () => {
    const game = await missedCheckout();

    act(() => game.current.toggleEdit("player1", 1));
    enter(game, 121);
    expect(game.current).toMatchObject({ isCheckoutPending: true, checkoutScore: 121 });
    // 121 can't be finished in fewer than 3 darts (the dialog offers only 3).
    await act(async () => game.current.handleCheckoutDartsSelected(3));

    expect(game.current.editTarget).toBeNull();
    expect(game.current.gameConfig?.legsWon).toEqual({ player1: 1, player2: 0 });
    // The next leg has started, Bob to throw first.
    expect(game.current).toMatchObject({ scores: { player1: 301, player2: 301 }, currentPlayer: "player2" });
    expect(game.current.stats.player1).toMatchObject({
      bestLeg: 6,
      highestCheckout: 121,
      totalMatchScore: 301,
      totalMatchDartsThrown: 6,
      firstNineScore: 301,
      firstNineDartsThrown: 6,
      oneHundredAndEightyCount: 1,
      oneHundredCount: 1,
    });
    expect(game.current.stats.player2).toMatchObject({ totalMatchScore: 60, totalMatchDartsThrown: 3, firstNineScore: 60, firstNineDartsThrown: 3 });
    await waitFor(() => expect(api.matches.get("m1")?.legs).toEqual([
      {
        starter: "initiator",
        winner: "initiator",
        checkoutDarts: 3,
        initiator: [180, 121],
        challenged: [60],
        // 121 in 3 darts: only the last could be at a double.
        dartsAtDouble: { initiator: 1, challenged: 0 },
      },
    ]));
  });

  it("leaves the leg as it was, still correcting, when the darts aren't chosen", async () => {
    const game = await missedCheckout();

    act(() => game.current.toggleEdit("player1", 1));
    enter(game, 121);
    act(() => game.current.cancelCheckout());

    expect(game.current).toMatchObject({ isCheckoutPending: false, scores: { player1: 21, player2: 196 }, currentPlayer: "player1" });
    expect(game.current.editTarget).toEqual({ player: "player1", row: 1 });
  });
});

describe("darts at a double", () => {
  /** 301 to 80 left for Alice: 221 in two visits, Bob scoring 60s. */
  async function onEighty(): Promise<Game> {
    const game = await signIn();
    await start(game);
    enter(game, 180);
    enter(game, 60);
    enter(game, 41);
    enter(game, 60);
    expect(game.current.scores.player1).toBe(80);
    return game;
  }

  it("asks how many darts missed at a double when the score doesn't say, then plays the visit with the answer", async () => {
    const game = await onEighty();

    enter(game, 60);

    // Not played yet: the question blocks the keypad and the history.
    expect(game.current).toMatchObject({ isDoublesQuestionOpen: true, doublesMissedOptions: [0, 1, 2], currentPlayer: "player1" });
    enter(game, 45);
    act(() => game.current.toggleEdit("player1", 0));
    expect(game.current.editTarget).toBeNull();

    missed(game, 2);

    expect(game.current).toMatchObject({ isDoublesQuestionOpen: false, scores: { player1: 20 }, currentPlayer: "player2" });
    expect(game.current.legHistory.player1.at(-1)).toMatchObject({ roundScore: 60, dartsAtDouble: 2 });
    expect(game.current.stats.player1).toMatchObject({ dartsAtDouble: 2, doublesHit: 0 });
  });

  it("doesn't ask when nothing could be at a double, even after a 0 (301 left: no bust is possible)", async () => {
    const game = await signIn();
    await start(game);

    enter(game, 0);
    expect(game.current.isDoublesQuestionOpen).toBe(false);
    enter(game, 60);
    enter(game, 180);
    expect(game.current.isDoublesQuestionOpen).toBe(false);

    expect(game.current.legHistory.player1.map((visit) => visit.dartsAtDouble)).toEqual([0, 0]);
    expect(game.current.checkoutPercentages.player1).toEqual({ hit: 0, darts: 0 });
  });

  it("asks after a 0 on a finish, as it may be a bust typed as 0 (6 left: D19 with the first dart busts)", async () => {
    const game = await signIn();
    await start(game);
    enter(game, 180);
    enter(game, 60);
    enter(game, 115);
    // From 121 to 6, a dart may have been thrown with a finish left.
    missed(game, 0);
    enter(game, 60);
    expect(game.current.scores.player1).toBe(6);

    enter(game, 0);

    // A bust or three misses, each dart aimed at the double or at a split (S2 to leave D2): 0 to 3.
    expect(game.current.doublesMissedOptions).toEqual([0, 1, 2, 3]);
    missed(game, 1);
    expect(game.current).toMatchObject({ scores: { player1: 6 }, currentPlayer: "player2" });
    expect(game.current.legHistory.player1.at(-1)).toMatchObject({ roundScore: 0, dartsAtDouble: 1 });
    expect(game.current.checkoutPercentages.player1).toEqual({ hit: 0, darts: 1 });
  });

  it("asks after a 0 from 2, as the first dart may have busted and been marked as 0", async () => {
    const game = await signIn();
    await start(game);
    enter(game, 180);
    enter(game, 60);
    enter(game, 119);
    // From 121 to 2, a dart may have been thrown with a finish left.
    missed(game, 0);
    enter(game, 60);
    expect(game.current.scores.player1).toBe(2);

    enter(game, 0);

    // From 2 every dart is at D1 (no split), and a bust can come with the first: 1 to 3, never 0.
    expect(game.current.doublesMissedOptions).toEqual([1, 2, 3]);
    missed(game, 1);
    expect(game.current.legHistory.player1.at(-1)).toMatchObject({ roundScore: 0, dartsAtDouble: 1 });
  });

  it("takes the visit back when the question is cancelled", async () => {
    const game = await onEighty();

    enter(game, 60);
    act(() => game.current.cancelDoublesQuestion());

    expect(game.current).toMatchObject({ isDoublesQuestionOpen: false, scores: { player1: 80 }, currentPlayer: "player1" });
    expect(game.current.legHistory.player1).toHaveLength(2);
  });

  it("asks after the darts a checkout used, when they don't say, counting the dart that hit", async () => {
    const game = await onEighty();

    enter(game, 80);
    await act(async () => game.current.handleCheckoutDartsSelected(3));
    // 80 in 3 darts: T20 then D10 twice (1 missed), or S20, S20, D20 (none).
    expect(game.current.doublesMissedOptions).toEqual([0, 1]);
    await act(async () => game.current.handleDoublesMissedSelected(1));

    expect(game.current.gameConfig?.legsWon.player1).toBe(1);
    expect(game.current.checkoutPercentages.player1).toEqual({ hit: 1, darts: 2 });
    await waitFor(() => expect(api.matches.get("m1")?.legs.at(-1)?.dartsAtDouble).toEqual({ initiator: 2, challenged: 0 }));
  });

  it("doesn't ask after a checkout whose darts say (80 in 2: T20, D10)", async () => {
    const game = await onEighty();

    await checkout(game, 80, 2);

    expect(game.current.isDoublesQuestionOpen).toBe(false);
    expect(game.current.checkoutPercentages.player1).toEqual({ hit: 1, darts: 1 });
  });

  it("asks again when a corrected visit's new score doesn't say, and keeps the old count until it's answered", async () => {
    const game = await onEighty();
    enter(game, 60);
    missed(game, 2);
    enter(game, 45);

    act(() => game.current.toggleEdit("player1", 2));
    enter(game, 40);
    // From 80, scoring 40: T20, S20 off D10… or S20, S20, miss.
    expect(game.current.isDoublesQuestionOpen).toBe(true);
    expect(game.current.legHistory.player1.at(-1)?.roundScore).toBe(60);
    act(() => game.current.cancelDoublesQuestion());
    expect(game.current.editTarget).toEqual({ player: "player1", row: 2 });

    enter(game, 40);
    missed(game, 1);

    expect(game.current.editTarget).toBeNull();
    expect(game.current.legHistory.player1.at(-1)).toMatchObject({ roundScore: 40, dartsAtDouble: 1 });
    expect(game.current.stats.player1.dartsAtDouble).toBe(1);
  });

  it("doesn't ask again when a correction's new score says", async () => {
    const game = await onEighty();
    enter(game, 60);
    missed(game, 2);
    enter(game, 45);

    // The 180 was a 140: nothing at a double from 301, and the 60 from 120 can still have had two.
    act(() => game.current.toggleEdit("player1", 0));
    enter(game, 140);

    expect(game.current.isDoublesQuestionOpen).toBe(false);
    expect(game.current.legHistory.player1.map((visit) => visit.dartsAtDouble)).toEqual([0, 0, 0]);
  });
});

describe("against a bot", () => {
  const BOT = { player2Name: "Bot (Level 5)", player2Subject: "bot:5" };

  it("throws the bot's visit a second after the user's, once per turn, and blocks the keypad meanwhile", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const game = await signIn();
    await start(game, BOT);
    expect(game.current).toMatchObject({ isBotMatch: true, isBotTurn: false });

    enter(game, 60);
    expect(game.current.isBotTurn).toBe(true);
    act(() => game.current.handleNumberPress("6"));
    expect(game.current.inputValue).toBe("");

    await act(() => vi.advanceTimersByTimeAsync(500));
    // A re-render mid-turn doesn't restart the bot's timer.
    act(() => game.current.toggleShowAverage());
    await act(() => vi.advanceTimersByTimeAsync(499));
    expect(game.current.legHistory.player2).toHaveLength(0);

    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(game.current.legHistory.player2).toHaveLength(1);
    expect(game.current).toMatchObject({ isBotTurn: false, currentPlayer: "player1" });

    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(game.current.legHistory.player2).toHaveLength(1);
  });

  it("doesn't let the user correct the bot's visits", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const game = await signIn();
    await start(game, BOT);
    enter(game, 60);
    await act(() => vi.advanceTimersByTimeAsync(1000));

    act(() => game.current.toggleEdit("player2", 0));
    expect(game.current.editTarget).toBeNull();
    act(() => game.current.toggleEdit("player1", 0));
    expect(game.current.editTarget).toEqual({ player: "player1", row: 0 });
  });

  it("throws first when chosen to, and can't be changed back once it's throwing", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const game = await signIn();
    await start(game, BOT);

    act(() => game.current.chooseFirstThrower("player2"));
    expect(game.current).toMatchObject({ isBotTurn: true, canChooseFirstThrower: false });
    act(() => game.current.chooseFirstThrower("player1"));
    expect(game.current.currentPlayer).toBe("player2");

    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(game.current.legHistory.player2).toHaveLength(1);
    expect(game.current).toMatchObject({ currentPlayer: "player1", canChooseFirstThrower: false });
  });

  it("stops the bot's turn when the match is left", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const game = await signIn();
    await start(game, BOT);
    enter(game, 60);

    act(() => game.current.startNewMatch());
    await act(() => vi.advanceTimersByTimeAsync(2000));

    expect(game.current.isGameStarted).toBe(false);
    expect(game.current.legHistory).toEqual({ player1: [], player2: [] });
  });
});

describe("signing in and out", () => {
  it("starts Google sign-in when there's no session", async () => {
    session.token = undefined;
    const { result } = renderHook(() => useGame());

    await act(() => result.current.handleLogin());

    expect(amplifyAuthModule.signInWithRedirect).toHaveBeenCalledWith({ provider: "Google" });
  });

  it("treats a session that can't be refreshed as none", async () => {
    session.error = new Error("refresh token expired");
    const { result } = renderHook(() => useGame());

    await act(() => result.current.handleLogin());

    expect(amplifyAuthModule.signInWithRedirect).toHaveBeenCalled();
  });

  it("reloads the user instead when already signed in (only their profile failed to load)", async () => {
    const reloads = vi.fn();
    hub.listen("dartsy-user", reloads);
    const { result } = renderHook(() => useGame());

    await act(() => result.current.handleLogin());

    expect(amplifyAuthModule.signInWithRedirect).not.toHaveBeenCalled();
    expect(reloads).toHaveBeenCalledWith(expect.objectContaining({ payload: { event: "reloadUser" } }));
  });

  it("reloads the user when Amplify says they're already signed in", async () => {
    session.token = undefined;
    const reloads = vi.fn();
    hub.listen("dartsy-user", reloads);
    amplifyAuthModule.signInWithRedirect.mockRejectedValue(Object.assign(new Error("signed in"), { name: "UserAlreadyAuthenticatedException" }));
    const { result } = renderHook(() => useGame());

    await act(() => result.current.handleLogin());

    expect(reloads).toHaveBeenCalled();
    expect(toasts).toEqual([]);
  });

  it("says so when sign-in can't start", async () => {
    session.token = undefined;
    amplifyAuthModule.signInWithRedirect.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useGame());

    await act(() => result.current.handleLogin());

    expect(toasts.at(-1)?.title).toBe("Login Failed");
  });

  it("sends an unsaved leg before signing out, then forgets the match", async () => {
    const game = await signIn();
    await start(game);
    api.fail("PUT", /updateState/, 500);
    await winLeg(game, "player1");
    await waitFor(() => expect(api.saves()).toHaveLength(1));

    await act(() => game.current.handleLogout());

    expect(api.saves()).toHaveLength(2);
    expect(api.matches.get("m1")?.initiatorUserMatchState.legsWon).toBe(1);
    expect(amplifyAuthModule.signOut).toHaveBeenCalled();
    expect(localStorage.getItem(MATCH_STORAGE_KEY)).toBeNull();
    expect(game.current).toMatchObject({ isLoggedIn: false, gameConfig: null, profile: { idpSubject: "" } });
  });

  it("shows signed out even if Amplify's sign-out fails", async () => {
    amplifyAuthModule.signOut.mockRejectedValue(new Error("offline"));
    const game = await signIn();

    await act(() => game.current.handleLogout());

    expect(game.current.isLoggedIn).toBe(false);
  });
});

describe("deleting the account", () => {
  it("deletes it, forgets the player on this device without saving what's owed, and signs out", async () => {
    const game = await signIn();
    localStorage.setItem("dartsy.cricket", JSON.stringify({ ownerSubject: ALICE.idpSubject }));
    await start(game);
    api.fail("PUT", /updateState/, 500);
    await winLeg(game, "player1");
    await waitFor(() => expect(api.saves()).toHaveLength(1));

    let isDeleted: boolean | undefined;
    await act(async () => { isDeleted = await game.current.handleDeleteAccount(); });

    expect(isDeleted).toBe(true);
    expect(api.registered).toBe(false);
    expect(api.saves()).toHaveLength(1);
    expect(localStorage.getItem(MATCH_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem("dartsy.cricket")).toBeNull();
    expect(amplifyAuthModule.signOut).toHaveBeenCalled();
    expect(game.current).toMatchObject({ isLoggedIn: false, gameConfig: null, profile: { idpSubject: "" } });
  });

  it("stays signed in, with everything kept, when it fails", async () => {
    const game = await signIn();
    localStorage.setItem("dartsy.cricket", JSON.stringify({ ownerSubject: ALICE.idpSubject }));
    api.fail("DELETE", /^\/user\/me$/, 500);

    let isDeleted: boolean | undefined;
    await act(async () => { isDeleted = await game.current.handleDeleteAccount(); });

    expect(isDeleted).toBe(false);
    expect(toasts.at(-1)?.title).toBe("Couldn't Delete Your Account");
    expect(localStorage.getItem("dartsy.cricket")).not.toBeNull();
    expect(amplifyAuthModule.signOut).not.toHaveBeenCalled();
    expect(game.current.isLoggedIn).toBe(true);
  });
});

describe("profile and lifetime stats", () => {
  it("saves the profile's name and location", async () => {
    const game = await signIn();

    await act(() => game.current.handleSaveProfile({ ...ALICE, name: "Alice B", location: "IE" }));

    expect(api.requests.at(-1)).toMatchObject({ method: "PUT", path: "/user/me/profile", body: { name: "Alice B", location: "IE" } });
    expect(game.current.profile.name).toBe("Alice B");
    expect(toasts.at(-1)?.title).toBe("Profile Saved!");
  });

  it.each([500, 401])("keeps the old profile when saving fails (%i)", async (status) => {
    const game = await signIn();
    api.fail("PUT", /profile/, status);

    await act(() => game.current.handleSaveProfile({ ...ALICE, name: "Alice B" }));

    expect(game.current.profile.name).toBe("Alice");
    expect(toasts.at(-1)?.title).toBe("Save Failed");
  });

  it("loads the lifetime stats each time they're asked for", async () => {
    Object.assign(api.lifetimeStats, { gamesPlayed: 4, gamesWon: 3, numberOfDartsThrown: 90, totalScore: 1500 });
    const game = await signIn();
    expect(game.current.lifetimeStats).toBeNull();

    await act(() => game.current.loadLifetimeStats());

    expect(game.current.lifetimeStats).toMatchObject({ gamesPlayed: 4, winPercentage: 75, lifetimeAverage: 50 });
    api.lifetimeStats.gamesPlayed = 5;
    await act(() => game.current.loadLifetimeStats());
    expect(game.current.lifetimeStats?.gamesPlayed).toBe(5);
    expect(api.requests.filter((r) => r.path.endsWith("lifetimeStats"))).toHaveLength(2);
  });

  it.each([500, 401])("shows zeros when the lifetime stats can't be loaded (%i)", async (status) => {
    const game = await signIn();
    api.fail("GET", /lifetimeStats/, status);

    await act(() => game.current.loadLifetimeStats());

    expect(game.current.lifetimeStats?.gamesPlayed).toBe(0);
  });

  it("toggles the match stats", async () => {
    const game = await signIn();

    act(() => game.current.toggleStatsScreen());

    expect(game.current.isStatsVisible).toBe(true);
  });

  it("is restoring once signed in until the stored match has been dealt with, whether or not there was one", async () => {
    const game = await signIn();

    await waitFor(() => expect(game.current.isRestoring).toBe(false));
  });
});
