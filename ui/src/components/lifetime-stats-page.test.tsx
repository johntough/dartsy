import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import LifetimeStatsPage from "@/components/lifetime-stats-page";
import type { LifetimeStats } from "@/lib/types";

const NONE: LifetimeStats = {
  gamesPlayed: 0,
  gamesWon: 0,
  winPercentage: 0,
  oneHundredPlusScores: 0,
  oneHundredFortyPlusScores: 0,
  oneHundredEightyScores: 0,
  lifetimeAverage: 0,
  highestCheckout: 0,
  bestLeg: 0,
  numberOfDartsThrown: 0,
  totalScore: 0,
  firstNineScore: 0,
  firstNineDartsThrown: 0,
  firstNineAverage: 0,
  dartsAtDouble: 0,
  doublesHit: 0,
};

const row = (label: string) => screen.getByText(label).parentElement;

describe("LifetimeStatsPage", () => {
  it("shows - for what a new player hasn't done yet, rather than 0", () => {
    render(<LifetimeStatsPage stats={NONE} onBack={() => {}} />);

    expect(row("Won")).toHaveTextContent("0 (0%)");
    expect(row("Highest checkout")).toHaveTextContent("-");
    expect(row("Best leg (501 only)")).toHaveTextContent("-");
    expect(row("Average")).toHaveTextContent("-");
    expect(row("First 9 average")).toHaveTextContent("-");
    expect(row("Checkout %")).toHaveTextContent("-");
    expect(row("Doubles hit")).toHaveTextContent("-");
  });

  it("shows the checkout % to one place, and the doubles hit of the darts at a double beneath", () => {
    render(<LifetimeStatsPage stats={{ ...NONE, doublesHit: 2, dartsAtDouble: 6 }} onBack={() => {}} />);

    expect(row("Checkout %")).toHaveTextContent(/^Checkout %33\.3%$/);
    expect(row("Doubles hit")).toHaveTextContent("2 of 6");
  });

  it("shows the big counts with thousands separated", () => {
    render(<LifetimeStatsPage stats={{ ...NONE, numberOfDartsThrown: 4212, totalScore: 89040, gamesPlayed: 1200 }} onBack={() => {}} />);

    expect(row("Darts thrown")).toHaveTextContent("4,212");
    expect(row("Points scored")).toHaveTextContent("89,040");
    expect(row("Played")).toHaveTextContent("1,200");
  });

  it("puts the average, checkout % and 180s first, and the rest under headings", () => {
    render(<LifetimeStatsPage stats={{ ...NONE, oneHundredEightyScores: 9, lifetimeAverage: 63.4166 }} onBack={() => {}} />);

    expect(row("Average")).toHaveTextContent("63.42");
    expect(row("180s")).toHaveTextContent("9");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Matches", "Scoring", "Finishing", "All time"]);
  });

  it("shows the first 9 average to two places", () => {
    render(<LifetimeStatsPage stats={{ ...NONE, firstNineScore: 1000, firstNineDartsThrown: 27, firstNineAverage: 111.111 }} onBack={() => {}} />);

    expect(row("First 9 average")).toHaveTextContent("111.11");
  });

  it("shows a whole win percentage without decimals", () => {
    render(<LifetimeStatsPage stats={{ ...NONE, gamesPlayed: 4, gamesWon: 2, winPercentage: 50, bestLeg: 12 }} onBack={() => {}} />);

    expect(row("Won")).toHaveTextContent("2 (50%)");
    expect(row("Best leg (501 only)")).toHaveTextContent("12 darts");
  });

  it("has a Back at the top and another below the stats, as the histories do", async () => {
    const onBack = vi.fn();
    render(<LifetimeStatsPage stats={NONE} onBack={onBack} />);

    const backs = screen.getAllByRole("button", { name: "Back" });
    expect(backs).toHaveLength(2);
    // The first before the stats, the second after them.
    const stat = screen.getByText("Played");
    expect(backs[0]!.compareDocumentPosition(stat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(backs[1]!.compareDocumentPosition(stat) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    for (const back of backs) await userEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(2);
  });
});
