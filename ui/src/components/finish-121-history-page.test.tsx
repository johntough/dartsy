import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Finish121HistoryPage from "@/components/finish-121-history-page";
import { api, finish121HistoryGame, resetFakes } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);

/* Loading, paging and Back are practice-history-page.tsx's, tested in round-the-board-history-page.test.tsx. */

beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const at = (day: number) => `2026-12-${String(day).padStart(2, "0")}T18:30:00.000Z`;
const rows = () => within(screen.getByRole("list", { name: "Finished games" })).getAllByRole("button");

describe("Finish121HistoryPage", () => {
  it("lists the games newest first: when, the highest checkout and its attempts, the best in green", async () => {
    api.finish121History = [
      finish121HistoryGame("g4", at(20), [0, 0]),
      finish121HistoryGame("g3", at(19), [0, 6, 9]),
      finish121HistoryGame("g2", at(18), [6, 9, 0]),
      finish121HistoryGame("g1", at(17), [3]),
    ];

    render(<Finish121HistoryPage onBack={() => {}} />);

    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(screen.getByRole("heading", { name: "121 Finish History" })).toBeInTheDocument();
    expect(rows().map((row) => row.textContent)).toEqual([
      "Sun, 20 Dec, 2026No checkout",
      "Sat, 19 Dec, 20261223 attempts",
      "Fri, 18 Dec, 2026, personal best1222 attempts",
      "Thu, 17 Dec, 20261211 attempt",
    ]);
    expect(rows().map((row) => row.classList.contains("bg-green-100"))).toEqual([false, false, true, false]);
  });

  it("never marks a game with no checkout as the personal best, even with nothing better", async () => {
    api.finish121History = [finish121HistoryGame("g1", at(20), [0])];
    render(<Finish121HistoryPage onBack={() => {}} />);
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).not.toHaveAccessibleName(/personal best/);

    await userEvent.click(rows()[0]!);
    expect(screen.getByText("No checkout")).toBeInTheDocument();
  });

  it("shows a game's every attempt, loading nothing more", async () => {
    api.finish121History = [finish121HistoryGame("g1", at(20), [0, 9, 3, 0])];
    render(<Finish121HistoryPage onBack={() => {}} />);
    await waitFor(() => expect(rows()).toHaveLength(1));

    await userEvent.click(rows()[0]!);

    expect(screen.getByRole("heading", { name: "Sun, 20 Dec, 2026" })).toBeInTheDocument();
    expect(screen.getByText(/^Highest checkout/)).toHaveTextContent("Highest checkout 122, in 3 attempts");
    const table = screen.getByRole("table", { name: "Target and result of each attempt" });
    expect(within(table).getAllByRole("row").slice(1).map((row) => row.textContent)).toEqual([
      "1121Missed",
      "2121Within 9",
      "31223 darts",
      "4123Missed",
    ]);
    expect(api.requests).toHaveLength(1);
  });

  it("says when there are none yet, and when they can't be loaded", async () => {
    api.fail("GET", /finish121/, 500);
    render(<Finish121HistoryPage onBack={() => {}} />);

    expect(await screen.findByText("Your 121 Finish history couldn't be loaded.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No games yet. 121 Finish games you finish/)).toBeInTheDocument();
  });
});
