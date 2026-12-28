import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import ScoreHistory from "@/components/score-history";
import type { LegHistory } from "@/hooks/use-game";

const visits = (...scores: number[]) =>
  scores.map((roundScore, i) => ({ roundScore, roundIndex: i + 1, winningScore: false, userSubject: "s", dartsAtDouble: 0 }));

const history: LegHistory = { player1: visits(100, 0), player2: visits(45) };

function renderHistory(props: Partial<Parameters<typeof ScoreHistory>[0]> = {}) {
  const onEditVisit = vi.fn();
  render(
    <ScoreHistory names={{ player1: "Alice", player2: "Bob" }} history={history} inputValue="" currentPlayer="player2" editing={null} onEditVisit={onEditVisit} {...props} />,
  );
  return onEditVisit;
}

/** Each row's cells as text: player 1, darts, player 2. */
const rows = () =>
  within(screen.getByRole("table"))
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));

describe("ScoreHistory", () => {
  it("shows a row per round, with the darts thrown and a bust as -", () => {
    renderHistory({ currentPlayer: null });

    expect(rows()).toEqual([
      ["100", "3", "45"],
      ["-", "6", ""],
    ]);
  });

  it("shows the score being typed in the thrower's next row", () => {
    renderHistory({ inputValue: "60" });

    expect(screen.getByRole("status", { name: "Score entered" })).toHaveTextContent("60");
    expect(rows()[1]).toEqual(["-", "6", "60"]);
  });

  it("corrects a visit when it's selected", async () => {
    const onEditVisit = renderHistory();

    await userEvent.click(screen.getByRole("button", { name: "Correct Alice's score of 100 at 3 darts" }));

    expect(onEditVisit).toHaveBeenCalledWith("player1", 0);
  });

  it("shows the visit being corrected with its old score until a new one is typed, and stops when selected again", async () => {
    const onEditVisit = renderHistory({ editing: { player: "player1", row: 0 } });

    expect(screen.getByRole("status", { name: "Corrected score for Alice at 3 darts" })).toHaveTextContent("100");
    // While correcting, the next visit isn't being entered.
    expect(screen.queryByRole("status", { name: "Score entered" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Stop correcting Alice's score at 3 darts" }));
    expect(onEditVisit).toHaveBeenCalledWith("player1", 0);
  });

  it("doesn't let a bot's visits, or any visit once the match is over, be selected", () => {
    renderHistory({ lockedPlayer: "player2" });
    expect(screen.queryByRole("button", { name: /Bob's score/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Alice's score of 100/ })).toBeInTheDocument();
  });

  it("can't select anything without an edit handler", () => {
    renderHistory({ onEditVisit: undefined, currentPlayer: null });

    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  it("shows that the bot is throwing in its next row", () => {
    renderHistory({ currentPlayer: null, throwingPlayer: "player2" });

    expect(screen.getByRole("cell", { name: "Throwing" })).toBeInTheDocument();
    expect(rows()[1]).toEqual(["-", "6", "…"]);
  });
});
