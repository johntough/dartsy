import { describe, expect, it } from "vitest";
import { announcement } from "@/components/score-announcement";

const visits = (...scores: number[]) =>
  scores.map((roundScore, i) => ({ roundScore, roundIndex: i + 1, winningScore: false, userSubject: "s", dartsAtDouble: 0 }));

const match: Parameters<typeof announcement>[0] = {
  names: { player1: "Alice", player2: "Bob" },
  scores: { player1: 401, player2: 501 },
  history: { player1: visits(100), player2: visits() },
  legsWon: { player1: 0, player2: 0 },
  currentPlayer: "player2",
  isOver: false,
};

describe("the score a screen reader hears", () => {
  it("says the last visit, what's left and who's to throw", () => {
    expect(announcement(match)).toBe("Alice scored 100, 401 left. Bob to throw, 501 left.");
  });

  it("says a bust or a 0 didn't score", () => {
    expect(announcement({ ...match, currentPlayer: "player1", history: { player1: visits(100), player2: visits(0) } })).toBe(
      "Bob didn't score, 501 left. Alice to throw, 401 left.",
    );
  });

  it("says the legs as a new one starts", () => {
    const newLeg = { ...match, history: { player1: visits(), player2: visits() }, legsWon: { player1: 1, player2: 0 } };
    expect(announcement(newLeg)).toBe("New leg. Legs won: Alice 1, Bob 0. Bob to throw.");
  });

  it("says nothing before the first visit, or once the match is over", () => {
    expect(announcement({ ...match, history: { player1: visits(), player2: visits() } })).toBe("");
    expect(announcement({ ...match, isOver: true })).toBe("");
  });
});
