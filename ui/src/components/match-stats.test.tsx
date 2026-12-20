import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import MatchStats from "@/components/match-stats";
import type { PlayerStats } from "@/hooks/use-scorer";

const player = (change: Partial<PlayerStats> = {}): PlayerStats => ({
  highestCheckout: 0,
  bestLeg: null,
  oneHundredAndEightyCount: 0,
  oneHundredAndFortyCount: 0,
  oneHundredCount: 0,
  totalMatchScore: 0,
  totalMatchDartsThrown: 0,
  firstNineScore: 0,
  firstNineDartsThrown: 0,
  dartsAtDouble: 0,
  doublesHit: 0,
  ...change,
});

function renderStats(p1: Partial<PlayerStats>, p2: Partial<PlayerStats>, legsWon = { player1: 2, player2: 1 }) {
  render(
    <MatchStats
      stats={{ player1: player(p1), player2: player(p2) }}
      player1Name="Alice"
      player2Name="Bob"
      player1Location="none"
      matchAverages={{ player1: 90, player2: 60 }}
      firstNineAverages={{ player1: 100, player2: 100 }}
      checkoutPercentages={{ player1: { hit: 1, darts: 4 }, player2: { hit: 0, darts: 0 } }}
      legsWon={legsWon}
      matchWinner={null}
    />,
  );
}

/** A stat's row: each figure, whether it's marked the better one, and each bar's width. */
function row(label: string) {
  const element = screen.getByText(label).parentElement!;
  const figures = [...element.querySelectorAll("dd")];
  const bars = [...element.querySelectorAll<HTMLElement>("[aria-hidden] > div > div")];
  return {
    figures: figures.map((dd) => dd.textContent),
    better: figures.map((dd) => dd.classList.contains("font-bold")),
    bars: bars.map((bar) => bar.style.width),
  };
}

describe("MatchStats", () => {
  it("draws each bar as a share of the larger figure, and marks the larger one", () => {
    renderStats({ oneHundredAndEightyCount: 3 }, { oneHundredAndEightyCount: 1 });

    expect(row("Three-dart average")).toEqual({ figures: ["90.00", "60.00"], better: [true, false], bars: ["100%", `${(60 / 90) * 100}%`] });
    expect(row("180s")).toEqual({ figures: ["3", "1"], better: [true, false], bars: ["100%", `${(1 / 3) * 100}%`] });
  });

  it("marks neither when they're level, and draws no bar for nothing yet", () => {
    renderStats({}, {});

    expect(row("First 9 average")).toEqual({ figures: ["100.00", "100.00"], better: [false, false], bars: ["100%", "100%"] });
    expect(row("140+")).toEqual({ figures: ["0", "0"], better: [false, false], bars: ["0%", "0%"] });
    expect(row("Highest checkout")).toEqual({ figures: ["-", "-"], better: [false, false], bars: ["0%", "0%"] });
  });

  it("gives the shorter best leg the full bar, and a missing one none", () => {
    renderStats({ bestLeg: 12 }, { bestLeg: 15 });
    expect(row("Best leg (darts)")).toEqual({ figures: ["12", "15"], better: [true, false], bars: ["100%", "80%"] });
  });

  it("marks a best leg over none", () => {
    renderStats({}, { bestLeg: 15 });
    expect(row("Best leg (darts)")).toEqual({ figures: ["-", "15"], better: [false, true], bars: ["0%", "100%"] });
  });

  it("shows the darts at a double smaller, after the checkout %, and no bar for none", () => {
    renderStats({}, {});
    expect(row("Checkout %")).toEqual({ figures: ["25.0% (1/4)", "-"], better: [true, false], bars: ["100%", "0%"] });
    expect(screen.getByText("(1/4)")).toHaveClass("text-sm");
  });

  it("shows the legs won as Match History does, and says them to a screen reader", () => {
    renderStats({}, {});
    expect(screen.getByText("Legs won: Alice 2, Bob 1.")).toHaveClass("sr-only");
    expect(screen.getByText("2")).toHaveClass("bg-green-700");
    expect(screen.getByText("1")).toHaveClass("bg-red-700");
  });

  it("shows level legs in grey", () => {
    renderStats({}, {}, { player1: 1, player2: 1 });
    expect(screen.getAllByText("1").map((badge) => badge.className.includes("bg-slate-600"))).toEqual([true, true]);
  });
});
