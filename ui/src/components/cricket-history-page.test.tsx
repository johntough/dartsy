import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CricketHistoryPage from "@/components/cricket-history-page";
import { api, cricketHistoryGame, resetFakes } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);

/* Loading, paging and Back are practice-history-page.tsx's, tested in round-the-board-history-page.test.tsx. */

beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const at = (day: number) => `2026-12-${String(day).padStart(2, "0")}T18:30:00.000Z`;
const rows = () => within(screen.getByRole("list", { name: "Finished games" })).getAllByRole("button");
const MISSES = ["M", "M", "M"];
/** Lost to the bot, throwing second: 1 mark in 6 darts. */
const LOST = { botLevel: 5, firstThrower: "bot" as const, visits: [["T20", "T19", "T18"], MISSES, ["T17", "T16", "T15"], ["S20", "M", "M"], ["D25", "S25"]] };

describe("CricketHistoryPage", () => {
  it("lists the games newest first: when, won or lost, the score and level, and the MPR, the best in green", async () => {
    api.cricketHistory = [cricketHistoryGame("g2", at(20), LOST), cricketHistoryGame("g1", at(19))];

    render(<CricketHistoryPage onBack={() => {}} />);

    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(screen.getByRole("heading", { name: "Cricket History" })).toBeInTheDocument();
    expect(rows().map((row) => row.textContent)).toEqual([
      "Sun, 20 Dec, 2026Lost0–0 · L50.50",
      "Sat, 19 Dec, 2026, personal bestWon0–0 · L37.88",
    ]);
    expect(rows().map((row) => row.classList.contains("bg-green-100"))).toEqual([false, true]);
  });

  it("shows a game: the result, when each target was closed, and every visit, loading nothing more", async () => {
    api.cricketHistory = [cricketHistoryGame("g2", at(20), LOST)];
    render(<CricketHistoryPage onBack={() => {}} />);
    await waitFor(() => expect(rows()).toHaveLength(1));

    await userEvent.click(rows()[0]!);

    expect(screen.getByRole("heading", { name: "Sun, 20 Dec, 2026" })).toBeInTheDocument();
    expect(screen.getByText(/marks per round/)).toHaveTextContent("Lost 0–0 against Elite amateur bot (level 5), 0.50 marks per round in 6 darts");
    // It closed nothing.
    expect(screen.queryByText(/^Closed/)).toBeNull();
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row").map((row) => row.textContent)).toEqual([
      "RoundBotYou",
      "1T20  T19  T18Miss  Miss  Miss",
      "2T17  T16  T15S20  Miss  Miss",
      "3Bull  25",
    ]);
    expect(api.requests).toHaveLength(1);
  });

  it("pages, and says when there are none yet, and when they can't be loaded", async () => {
    api.fail("GET", /cricket/, 500);
    render(<CricketHistoryPage onBack={() => {}} />);

    expect(await screen.findByText("Your Cricket history couldn't be loaded.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No games yet. Cricket games you finish/)).toBeInTheDocument();
  });

  it("loads the next page with its cursor", async () => {
    api.historyPageSize = 1;
    api.cricketHistory = [cricketHistoryGame("g2", at(20)), cricketHistoryGame("g1", at(19), LOST)];
    render(<CricketHistoryPage onBack={() => {}} />);
    await waitFor(() => expect(rows()).toHaveLength(1));

    await userEvent.click(screen.getByRole("button", { name: /more/i }));

    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(api.requests.at(-1)!.path).toBe("/practice/cricket/history?cursor=1");
  });
});
