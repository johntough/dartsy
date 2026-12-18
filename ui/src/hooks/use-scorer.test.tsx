import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useScorer } from "@/hooks/use-scorer";
import { newMatch } from "@/lib/match-requests";
import { createMatchStore } from "@/lib/match-store";
import { createMatchSync, type MatchServer } from "@/lib/match-sync";
import type { MatchData } from "@/lib/types";

/*
 * The scorer with no one signed in, as a tournament's board will use it: an owner that isn't a user, and a server that
 * isn't Play mode's. Nothing of sign-in is faked here, so needing it would fail. Everything the marker can do is
 * covered by Play mode's tests (use-game.test.tsx).
 */

const BOARD = "tournament-1:board-3";

let saved: MatchData[];
const server: MatchServer = {
  save: async (match) => {
    saved.push(match);
    return "saved";
  },
  fetch: async () => ({ kind: "unavailable" }),
};

beforeEach(() => {
  localStorage.clear();
  saved = [];
});

/** The scorer as a page load starts it, once anything stored has been restored. */
async function openScorer() {
  const sync = createMatchSync(createMatchStore(), server);
  const { result } = renderHook(() => useScorer(sync, BOARD));
  await act(async () => {});
  return result;
}

describe("useScorer", () => {
  it("scores a match to the end for an owner who isn't a user, and saves it to the server it's given", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const scorer = await openScorer();
    const ann = { idpSubject: "top", name: "Ann", location: "none" };
    act(() => scorer.current.start(newMatch("m1", ann, { initialScore: 301, legs: 1, player2Name: "Bob", player2Subject: "bottom" })));
    const enter = (score: number) => {
      for (const digit of String(score)) act(() => scorer.current.handleNumberPress(digit));
      act(() => scorer.current.handleSubmit());
    };
    enter(180);

    // A refresh in the middle of the leg carries on from there.
    const refreshed = await openScorer();
    expect(refreshed.current).toMatchObject({ scores: { player1: 121, player2: 301 }, currentPlayer: "player2", isRestoring: false });
    for (const digit of "60") act(() => refreshed.current.handleNumberPress(digit));
    act(() => refreshed.current.handleSubmit());
    for (const digit of "121") act(() => refreshed.current.handleNumberPress(digit));
    act(() => refreshed.current.handleSubmit());
    await act(async () => refreshed.current.handleCheckoutDartsSelected(3));

    expect(refreshed.current).toMatchObject({ matchWinner: "player1", isMatchWinnerDialogOpen: true });
    expect(saved).toEqual([expect.objectContaining({ matchId: "m1", matchStatus: "COMPLETED" })]);
  });
});
