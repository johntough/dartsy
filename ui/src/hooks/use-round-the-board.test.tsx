import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useRoundTheBoard } from "@/hooks/use-round-the-board";
import { DOUBLES, hit, newGame, type RoundTheBoardGame } from "@/lib/round-the-board";
import { ROUND_THE_BOARD_STORAGE_KEY, storedRoundTheBoard } from "@/lib/round-the-board-storage";
import { api, resetFakes } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);

/*
 * Round the Board as the player plays it, through the hook, against the fake match-engine and the real localStorage.
 * Spec: round-the-board.
 */

beforeEach(() => {
  resetFakes();
});

const ALICE = "sub-alice";
const GAME_IDS = ["game-1", "game-2", "game-3"];

type Hook = { current: ReturnType<typeof useRoundTheBoard> };

function render(owner = ALICE) {
  const ids = [...GAME_IDS];
  return renderHook(({ subject }) => useRoundTheBoard(subject, () => ids.shift()!), { initialProps: { subject: owner } });
}

function stored(): unknown {
  const raw = localStorage.getItem(ROUND_THE_BOARD_STORAGE_KEY);
  return raw === null ? null : JSON.parse(raw);
}

/** Every double hit first time, except the last: one hit from the end. */
function store(game: RoundTheBoardGame, owner = ALICE) {
  localStorage.setItem(ROUND_THE_BOARD_STORAGE_KEY, JSON.stringify(storedRoundTheBoard(game, owner)));
}

function oneFromTheEnd(gameId = "stored-game"): RoundTheBoardGame {
  let game = newGame(gameId);
  for (let double = 1; double < DOUBLES; double++) game = hit(game);
  return game;
}

/** Settles the save: the request, then its outcome. */
async function settle() {
  await act(async () => {});
  await act(async () => {});
}

async function throwDarts(result: Hook, darts: string) {
  for (const dart of darts) {
    act(() => (dart === "h" ? result.current.hit() : dart === "m" ? result.current.miss() : result.current.undo()));
  }
  await settle();
}

describe("useRoundTheBoard", () => {
  it("starts with no game, and opening it starts a new one at double 1, stored", () => {
    const { result } = render();
    expect(result.current.game).toBeNull();
    expect(result.current.isActive).toBe(false);
    expect(result.current.canResume).toBe(false);

    act(() => result.current.open());

    expect(result.current.isActive).toBe(true);
    expect(result.current.game).toEqual(newGame("game-1"));
    expect(result.current.saveState).toBe("idle");
    expect(stored()).toEqual(storedRoundTheBoard(newGame("game-1"), ALICE));
  });

  it("stores every dart, and an undo", async () => {
    const { result } = render();
    act(() => result.current.open());

    await throwDarts(result, "mmhmu");

    const game = { gameId: "game-1", completed: [3], current: 0 };
    expect(result.current.game).toEqual(game);
    expect(stored()).toEqual(storedRoundTheBoard(game, ALICE));
    expect(api.requests).toEqual([]);
  });

  it("does nothing on a dart with no game", () => {
    const { result } = render();

    act(() => result.current.hit());

    expect(result.current.game).toBeNull();
    expect(stored()).toBeNull();
  });

  it("saves the game as soon as double 20 is hit, then forgets it", async () => {
    const { result } = render();
    act(() => result.current.open());

    await throwDarts(result, "m" + "h".repeat(DOUBLES - 1));
    expect(api.roundTheBoardGames).toEqual([]);
    act(() => result.current.hit());
    expect(result.current.saveState).toBe("saving");
    await settle();

    expect(api.roundTheBoardGames).toEqual([{ gameId: "game-1", dartsPerDouble: [2, ...Array(19).fill(1)] }]);
    expect(result.current.saveState).toBe("saved");
    expect(stored()).toBeNull();
    // The result stays on screen until the player leaves it.
    expect(result.current.isActive).toBe(true);
    expect(result.current.canResume).toBe(false);
  });

  it("keeps a game whose save failed, and Retry sends it again", async () => {
    api.fail("POST", /roundTheBoard/, 500);
    store(oneFromTheEnd());
    const { result } = render();
    act(() => result.current.open());

    await throwDarts(result, "h");

    expect(result.current.saveState).toBe("failed");
    expect(stored()).not.toBeNull();
    expect(result.current.canResume).toBe(true);

    act(() => result.current.retrySave());
    expect(result.current.saveState).toBe("saving");
    await settle();

    expect(result.current.saveState).toBe("saved");
    expect(api.roundTheBoardGames.map((game) => game.gameId)).toEqual(["stored-game"]);
    expect(stored()).toBeNull();
  });

  it("resumes a stored game: Round the Board opens it rather than a new one", async () => {
    store(oneFromTheEnd());
    const { result } = render();

    expect(result.current.canResume).toBe(true);
    expect(result.current.isActive).toBe(false);
    act(() => result.current.open());

    expect(result.current.isActive).toBe(true);
    expect(result.current.game).toEqual(oneFromTheEnd());
  });

  it("sends a finished game that wasn't saved as soon as the player is back", async () => {
    store(hit(oneFromTheEnd()));
    const { result } = render();
    await settle();

    expect(api.roundTheBoardGames.map((game) => game.gameId)).toEqual(["stored-game"]);
    expect(result.current.canResume).toBe(false);
    expect(stored()).toBeNull();
    // Round the Board then starts a new game.
    act(() => result.current.open());
    expect(result.current.game).toEqual(newGame("game-1"));
  });

  it("only picks up the signed-in player's game, and drops it when they sign out", () => {
    store(oneFromTheEnd(), "sub-bob");
    const { result, rerender } = render("");
    expect(result.current.game).toBeNull();

    rerender({ subject: ALICE });
    expect(result.current.game).toBeNull();

    rerender({ subject: "sub-bob" });
    expect(result.current.game).toEqual(oneFromTheEnd());
    act(() => result.current.open());

    rerender({ subject: "" });
    expect(result.current.game).toBeNull();
    expect(result.current.isActive).toBe(false);
  });

  it("leaving keeps the game to resume; ending it throws it away", async () => {
    const { result } = render();
    act(() => result.current.open());
    await throwDarts(result, "mh");

    act(() => result.current.leave());
    expect(result.current.isActive).toBe(false);
    expect(result.current.canResume).toBe(true);
    expect(stored()).not.toBeNull();

    act(() => result.current.open());
    act(() => result.current.endGame());

    expect(result.current.isActive).toBe(false);
    expect(result.current.game).toBeNull();
    expect(stored()).toBeNull();
    expect(api.roundTheBoardGames).toEqual([]);
  });

  it("Play Again starts a new game after a saved one", async () => {
    store(oneFromTheEnd());
    const { result } = render();
    act(() => result.current.open());
    await throwDarts(result, "h");

    act(() => result.current.playAgain());

    expect(result.current.game).toEqual(newGame("game-1"));
    expect(result.current.saveState).toBe("idle");
    expect(result.current.isActive).toBe(true);
    expect(stored()).toEqual(storedRoundTheBoard(newGame("game-1"), ALICE));
  });

  it("gives each new game a random UUID by default", () => {
    const { result } = renderHook(() => useRoundTheBoard(ALICE));

    act(() => result.current.open());

    expect(result.current.game?.gameId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
