import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Bobs27HistoryPage from "@/components/bobs-27-history-page";
import { api, bobs27HistoryGame, resetFakes } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);

/* Loading, paging and Back are practice-history-page.tsx's, tested in round-the-board-history-page.test.tsx. */

beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const at = (day: number) => `2026-12-${String(day).padStart(2, "0")}T18:30:00.000Z`;
const BUST = [0, 0, 0, 0, 0];
const rows = () => within(screen.getByRole("list", { name: "Finished games" })).getAllByRole("button");

describe("Bobs27HistoryPage", () => {
  it("lists the games newest first: when, the score and its grade, the highest in green", async () => {
    api.bobs27History = [
      bobs27HistoryGame("g3", at(20), BUST),
      bobs27HistoryGame("g2", at(19)),
      bobs27HistoryGame("g1", at(18), [...Array(20).fill(1), 0]),
    ];

    render(<Bobs27HistoryPage onBack={() => {}} />);

    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(screen.getByRole("heading", { name: "Bob's 27 History" })).toBeInTheDocument();
    expect(rows().map((row) => row.textContent)).toEqual([
      "Sun, 20 Dec, 2026−3Off day",
      "Sat, 19 Dec, 2026, personal best497Strong",
      "Fri, 18 Dec, 2026397Strong",
    ]);
    expect(rows().map((row) => row.classList.contains("bg-green-100"))).toEqual([false, true, false]);
  });

  it("never marks a bust as the personal best, even with nothing better", async () => {
    api.bobs27History = [bobs27HistoryGame("g1", at(20), BUST)];

    render(<Bobs27HistoryPage onBack={() => {}} />);

    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).not.toHaveAccessibleName(/personal best/);
  });

  it("shows a game's every round, loading nothing more", async () => {
    api.bobs27History = [bobs27HistoryGame("g1", at(20), [1, 0, 0, 0, 0, 0])];
    render(<Bobs27HistoryPage onBack={() => {}} />);
    await waitFor(() => expect(rows()).toHaveLength(1));

    await userEvent.click(rows()[0]!);

    expect(screen.getByRole("heading", { name: "Sun, 20 Dec, 2026" })).toBeInTheDocument();
    expect(screen.getByText(/^Scored/)).toHaveTextContent("Scored −11: Off day");
    const table = screen.getByRole("table", { name: "Hits, points and score in each round" });
    expect(within(table).getAllByRole("row").slice(1).map((row) => row.textContent)).toEqual([
      "Double 11+229",
      "Double 20−425",
      "Double 30−619",
      "Double 40−811",
      "Double 50−101",
      "Double 60−12−11",
    ]);
    expect(api.requests).toHaveLength(1);
  });

  it("says when there are none yet, and when they can't be loaded", async () => {
    api.fail("GET", /bobs27/, 500);
    render(<Bobs27HistoryPage onBack={() => {}} />);

    expect(await screen.findByText("Your Bob's 27 history couldn't be loaded.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No games yet. Bob's 27 games you finish/)).toBeInTheDocument();
  });
});
