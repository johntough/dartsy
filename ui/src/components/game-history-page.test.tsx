import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import GameHistoryPage from "@/components/game-history-page";
import { api, historyMatch, resetFakes } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);

beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const at = (day: number) => `2026-12-${String(day).padStart(2, "0")}T18:30:00.000Z`;

/** The match is in the address, in the app (stats-screen.tsx). */
function Page({ onBack }: { onBack: () => void }) {
  const [matchId, setMatchId] = useState<string | null>(null);
  return <GameHistoryPage matchId={matchId} onOpenMatch={setMatchId} onBackToList={() => setMatchId(null)} onBack={onBack} />;
}

function renderPage() {
  const onBack = vi.fn();
  render(<Page onBack={onBack} />);
  return { onBack };
}

const rows = () => within(screen.getByRole("list", { name: "Completed matches" })).getAllByRole("button");

describe("GameHistoryPage", () => {
  it("lists the matches newest first: when, against whom, the result and the average", async () => {
    api.history = [
      historyMatch("m2", at(10)),
      historyMatch("m1", at(9), {
        won: false,
        opponentIsBot: true,
        player: { ...historyMatch("m1", at(9)).player, legsWon: 0, totalMatchScore: 600, totalMatchDartsThrown: 30 },
        opponent: { ...historyMatch("m1", at(9)).opponent, name: "Bot (Level 3)", legsWon: 2 },
      }),
    ];

    renderPage();

    await waitFor(() => expect(rows()).toHaveLength(2));
    // The day and the format on top; the names either side of the legs won, each with their average below.
    expect(rows()[0]).toHaveTextContent(/^Thu, 10 Dec, 2026 - Best of 3/);
    expect(rows()[0]).toHaveTextContent("Alice21Bob95.54 Avg74.69 Avg");
    expect(rows()[1]).toHaveTextContent("Alice02Bot (Level 3)60.00 Avg");
    // A screen reader hears the result, as the match's own heading gives it, and each average.
    expect(rows()[0]).toHaveAccessibleName(/Won 2–1 vs Bob\..*Alice averaged 95\.54\. Bob averaged 74\.69\./);
    expect(rows()[1]).toHaveAccessibleName(/Lost 0–2 vs Bot \(Level 3\)\./);
  });

  it("says so when there are no matches yet", async () => {
    renderPage();

    expect(await screen.findByText(/No matches yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Load more/ })).toBeNull();
  });

  it("loads more, 20 at a time, until there are no more", async () => {
    api.history = Array.from({ length: 23 }, (_, i) => historyMatch(`m${i}`, at(28 - i)));

    renderPage();

    await waitFor(() => expect(rows()).toHaveLength(20));
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));

    await waitFor(() => expect(rows()).toHaveLength(23));
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
    expect(api.requests.map((r) => r.path)).toEqual(["/user/me/matches", "/user/me/matches?cursor=20"]);
  });

  it("keeps what it has when more can't be loaded, and can try again", async () => {
    api.history = Array.from({ length: 21 }, (_, i) => historyMatch(`m${i}`, at(28 - i)));
    renderPage();
    await waitFor(() => expect(rows()).toHaveLength(20));

    api.fail("GET", /cursor/, 500);
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));

    expect(await screen.findByText(/More matches couldn't be loaded/)).toBeInTheDocument();
    expect(rows()).toHaveLength(20);
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(rows()).toHaveLength(21));
  });

  it("says when the history can't be loaded, and tries again", async () => {
    api.history = [historyMatch("m1", at(9))];
    api.fail("GET", /^\/user\/me\/matches$/, 500);

    renderPage();

    expect(await screen.findByText(/couldn't be loaded/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(rows()).toHaveLength(1));
  });

  // One Back above the list, one below it.
  it.each([["top", 0], ["bottom", 1]])("goes back from the %s", async (_, index) => {
    const { onBack } = renderPage();
    await screen.findByText(/No matches yet/);

    const backs = screen.getAllByRole("button", { name: "Back" });
    expect(backs).toHaveLength(2);
    await userEvent.click(backs[index]!);

    expect(onBack).toHaveBeenCalledOnce();
  });

  describe("a match", () => {
    beforeEach(() => {
      api.history = [historyMatch("m2", at(10)), historyMatch("m1", at(9))];
    });

    async function openFirst() {
      renderPage();
      await waitFor(() => expect(rows()).toHaveLength(2));
      await userEvent.click(rows()[0]);
      await screen.findByRole("heading", { name: /Won 2–1 vs Bob/ });
    }

    const leg = (n: number) => screen.getByRole("table", { name: new RegExp(`^Leg ${n}:`) });
    const cells = (table: HTMLElement) =>
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));

    it("opens with the match stats and every leg, visit by visit", async () => {
      await openFirst();

      // No summary above the stats, which already show it: the result is the page's heading, for screen readers only.
      expect(screen.queryByText(/Best of 3/)).toBeNull();
      expect(screen.getByRole("heading", { level: 1, name: "Won 2–1 vs Bob" })).toHaveClass("sr-only");
      expect(screen.getByText("Match Stats")).toBeInTheDocument();
      expect(screen.getByText("Three-dart average").parentElement).toHaveTextContent("95.54");
      // Alice won two legs with 4 darts at a double; Bob one with 3.
      expect(screen.getByText("Checkout %").parentElement).toHaveTextContent("50.0% (2/4)33.3% (1/3)");
      expect(screen.getAllByRole("table")).toHaveLength(3);
      // Alice's visits | darts | Bob's: the loser's last visit carries what they had left; the winner's darts head the leg.
      expect(cells(leg(1))).toEqual([
        ["100", "3", "60"],
        ["140", "6", "45"],
        ["60", "9", "100"],
        ["81", "12", "85211 left"],
        ["120", "15", ""],
      ]);
      expect(within(leg(1)).getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Alice", "Darts", "Bob"]);
      expect(screen.getByText("Alice in 14 darts")).toBeInTheDocument();
      expect(screen.getByText("Bob in 15 darts")).toBeInTheDocument();
      expect(screen.queryByText(/threw first/)).toBeNull();
      // A bust shows as "-"; a one-dart checkout counts one.
      expect(cells(leg(3))[1]).toEqual(["140", "6", "-"]);
      expect(screen.getByText("Alice in 13 darts")).toBeInTheDocument();
      expect(cells(leg(2))[3]).toEqual(["60261 left", "12", "121"]);
    });

    // One Back above the match, one below it.
    it.each([["top", 0], ["bottom", 1]])("goes back to the list as it was, without reloading it, from the %s", async (_, index) => {
      await openFirst();

      const backs = screen.getAllByRole("button", { name: "Back to History" });
      expect(backs).toHaveLength(2);
      await userEvent.click(backs[index]!);

      expect(rows()).toHaveLength(2);
      expect(api.requests.map((r) => r.path)).toEqual(["/user/me/matches", "/user/me/matches/m2"]);
    });

    it("opens the match at the top, and goes back to where the list was", async () => {
      vi.spyOn(window, "scrollTo").mockImplementation(() => {});
      renderPage();
      await waitFor(() => expect(rows()).toHaveLength(2));
      Object.defineProperty(window, "scrollY", { value: 480, configurable: true });

      await userEvent.click(rows()[0]);
      await screen.findByRole("heading", { name: /Won 2–1 vs Bob/ });
      expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);

      await userEvent.click(screen.getAllByRole("button", { name: "Back to History" })[0]!);
      expect(window.scrollTo).toHaveBeenLastCalledWith(0, 480);
      expect(rows()).toHaveLength(2);
    });

    it("says when the match can't be opened, and opens it on a second try", async () => {
      renderPage();
      await waitFor(() => expect(rows()).toHaveLength(2));
      api.fail("GET", /\/m2$/, 500);

      await userEvent.click(rows()[0]);

      expect(await screen.findByText(/This match couldn't be loaded/)).toBeInTheDocument();
      await userEvent.click(rows()[0]);
      expect(await screen.findByRole("heading", { name: /Won 2–1 vs Bob/ })).toBeInTheDocument();
    });

    it("says which legs weren't recorded, for a match in progress when the history began", async () => {
      const match = historyMatch("m3", at(11));
      api.history = [{ ...match, legs: match.legs.slice(1) }, { ...match, matchId: "m4", legs: [] }];
      renderPage();
      await waitFor(() => expect(rows()).toHaveLength(2));

      await userEvent.click(rows()[0]);
      expect(await screen.findByText("Leg-by-leg scores weren't recorded for the first leg of this match.")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Leg 2" })).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Leg 1" })).toBeNull();
      // Only the legs kept count: Bob's, and Alice's last.
      expect(screen.getByText("Checkout %").parentElement).toHaveTextContent("50.0% (1/2)33.3% (1/3)");

      await userEvent.click(screen.getAllByRole("button", { name: "Back to History" })[0]!);
      await userEvent.click(rows()[1]);
      expect(await screen.findByText("Leg-by-leg scores weren't recorded for this match.")).toBeInTheDocument();
      expect(screen.queryAllByRole("table")).toHaveLength(0);
    });

    // Names only, for room on a phone: the flag is on the scoreboard, and a bot's name says it's one.
    it("names the players above the legs, with no flag or icon, a bot by its name", async () => {
      api.history = [historyMatch("m3", at(11), { opponentIsBot: true, opponent: { ...historyMatch("m3", at(11)).opponent, name: "Bot (Level 7)" } })];
      renderPage();
      await waitFor(() => expect(rows()).toHaveLength(1));

      await userEvent.click(rows()[0]);

      expect(await screen.findByText("Bot (Level 7)", { selector: "p" })).toBeInTheDocument();
      expect(screen.queryByText("🇬🇧")).toBeNull();
      expect(screen.queryByLabelText("Bot")).toBeNull();
    });
  });
});
