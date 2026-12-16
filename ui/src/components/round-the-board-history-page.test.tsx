import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RoundTheBoardHistoryPage from "@/components/round-the-board-history-page";
import { api, resetFakes, roundTheBoardHistoryGame } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);

beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const at = (day: number) => `2026-12-${String(day).padStart(2, "0")}T18:30:00.000Z`;

function renderPage() {
  const onBack = vi.fn();
  render(<RoundTheBoardHistoryPage onBack={onBack} />);
  return { onBack };
}

const rows = () => within(screen.getByRole("list", { name: "Finished games" })).getAllByRole("button");

describe("RoundTheBoardHistoryPage", () => {
  it("lists the games newest first: when, the darts it took and the success rate", async () => {
    api.roundTheBoardHistory = [roundTheBoardHistoryGame("g2", at(10)), roundTheBoardHistoryGame("g1", at(9), Array(20).fill(5))];

    renderPage();

    expect(screen.getByRole("status", { name: "Loading your games" })).toBeInTheDocument();
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(screen.getByRole("heading", { name: "Round The Board History" })).toBeInTheDocument();
    expect(rows()[0]).toHaveTextContent("Thu, 10 Dec, 2026, personal best81 darts24.7%");
    expect(rows()[1]).toHaveTextContent("Wed, 9 Dec, 2026100 darts20.0%");
  });

  describe("the personal best", () => {
    const darts = (atD20: number) => [...Array(19).fill(1), atD20];
    const isBest = (row: HTMLElement) => row.classList.contains("bg-green-100");

    it("is in green, every game that equals it, and a screen reader hears it", async () => {
      api.roundTheBoardHistory = [
        roundTheBoardHistoryGame("g4", at(12), darts(30)),
        roundTheBoardHistoryGame("g3", at(11), darts(5)),
        roundTheBoardHistoryGame("g2", at(10), darts(9)),
        roundTheBoardHistoryGame("g1", at(9), darts(5)),
      ];

      renderPage();

      await waitFor(() => expect(rows()).toHaveLength(4));
      expect(rows().map(isBest)).toEqual([false, true, false, true]);
      expect(rows()[1]).toHaveAccessibleName(/^Fri, 11 Dec, 2026 ?, personal best 24 darts/);
      expect(rows()[0]).not.toHaveAccessibleName(/personal best/);
    });

    it("is the best of every game, so none is green until the page with it has loaded", async () => {
      api.roundTheBoardHistory = Array.from({ length: 21 }, (_, i) =>
        roundTheBoardHistoryGame(`g${i}`, at(28 - i), darts(i === 20 ? 1 : 10)),
      );

      renderPage();

      await waitFor(() => expect(rows()).toHaveLength(20));
      expect(rows().some(isBest)).toBe(false);
      await userEvent.click(screen.getByRole("button", { name: "Load more" }));
      await waitFor(() => expect(rows()).toHaveLength(21));
      expect(rows().map(isBest)).toEqual([...Array(20).fill(false), true]);
    });
  });

  it("says so when there are no games yet", async () => {
    renderPage();

    expect(await screen.findByText(/No games yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Load more/ })).toBeNull();
  });

  it("loads more, 20 at a time, until there are no more", async () => {
    api.roundTheBoardHistory = Array.from({ length: 23 }, (_, i) => roundTheBoardHistoryGame(`g${i}`, at(28 - i)));

    renderPage();

    await waitFor(() => expect(rows()).toHaveLength(20));
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));

    await waitFor(() => expect(rows()).toHaveLength(23));
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
    expect(api.requests.map((r) => r.path)).toEqual([
      "/practice/roundTheBoard/history",
      "/practice/roundTheBoard/history?cursor=20",
    ]);
  });

  it("keeps what it has when more can't be loaded, and can try again", async () => {
    api.roundTheBoardHistory = Array.from({ length: 21 }, (_, i) => roundTheBoardHistoryGame(`g${i}`, at(28 - i)));
    renderPage();
    await waitFor(() => expect(rows()).toHaveLength(20));

    api.fail("GET", /cursor/, 500);
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));

    expect(await screen.findByText(/More games couldn't be loaded/)).toBeInTheDocument();
    expect(rows()).toHaveLength(20);
    expect(screen.getByRole("button", { name: "Load more" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(rows()).toHaveLength(21));
    expect(screen.queryByText(/More games couldn't be loaded/)).toBeNull();
  });

  it("says when the history can't be loaded, and tries again", async () => {
    api.roundTheBoardHistory = [roundTheBoardHistoryGame("g1", at(9))];
    api.fail("GET", /^\/practice\/roundTheBoard\/history$/, 500);

    renderPage();

    expect(await screen.findByText(/couldn't be loaded/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(rows()).toHaveLength(1));
  });

  it("shows nothing late when it has gone before the history arrives", async () => {
    renderPage();
    cleanup();

    // Nothing to see: unmounted, the late page must not be set (React would warn) and nothing throws.
    await waitFor(() => expect(api.requests).toHaveLength(1));
  });

  // One Back above the list, one below it.
  it.each([["top", 0], ["bottom", 1]])("goes back from the %s", async (_, index) => {
    const { onBack } = renderPage();
    await screen.findByText(/No games yet/);

    const backs = screen.getAllByRole("button", { name: "Back" });
    expect(backs).toHaveLength(2);
    await userEvent.click(backs[index]!);

    expect(onBack).toHaveBeenCalledOnce();
  });

  describe("a game", () => {
    beforeEach(() => {
      api.roundTheBoardHistory = [roundTheBoardHistoryGame("g2", at(10)), roundTheBoardHistoryGame("g1", at(9))];
    });

    async function openFirst() {
      renderPage();
      await waitFor(() => expect(rows()).toHaveLength(2));
      await userEvent.click(rows()[0]);
    }

    it("shows every double, 1 to 20, with its darts and success rate, loading nothing more", async () => {
      await openFirst();

      expect(screen.getByRole("heading", { name: "Thu, 10 Dec, 2026" })).toBeInTheDocument();
      expect(screen.getByText(/success rate$/, { selector: "p" })).toHaveTextContent("81 darts, 24.7% success rate");
      const table = screen.getByRole("table", { name: "Darts and success rate at each double" });
      const body = within(table).getAllByRole("row").slice(1);
      expect(body).toHaveLength(20);
      expect(body[0]).toHaveTextContent("D1333.3%");
      expect(body[1]).toHaveTextContent("D21100.0%");
      expect(body[19]).toHaveTextContent("D201010.0%");
      expect(within(body[2]!).getByRole("rowheader")).toHaveTextContent("D3");
      expect(api.requests).toHaveLength(1);
    });

    it.each([["top", 0], ["bottom", 1]])("goes back to the list as it was, from the %s", async (_, index) => {
      await openFirst();

      const backs = screen.getAllByRole("button", { name: "Back to History" });
      expect(backs).toHaveLength(2);
      await userEvent.click(backs[index]!);

      expect(rows()).toHaveLength(2);
      expect(api.requests).toHaveLength(1);
    });
  });
});
