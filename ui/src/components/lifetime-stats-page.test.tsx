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

    expect(row("Games Won")).toHaveTextContent("0 (0%)");
    expect(row("Highest Checkout")).toHaveTextContent("-");
    expect(row("Best Leg (501 games only)")).toHaveTextContent("-");
    expect(row("Lifetime Average")).toHaveTextContent("-");
    expect(row("First 9 Average")).toHaveTextContent("-");
    expect(row("Checkout %")).toHaveTextContent("-");
  });

  it("shows the checkout % to one place, with the doubles hit and darts at a double", () => {
    render(<LifetimeStatsPage stats={{ ...NONE, doublesHit: 2, dartsAtDouble: 6 }} onBack={() => {}} />);

    expect(row("Checkout %")).toHaveTextContent("33.3% (2/6)");
  });

  it("shows the first 9 average to two places", () => {
    render(<LifetimeStatsPage stats={{ ...NONE, firstNineScore: 1000, firstNineDartsThrown: 27, firstNineAverage: 111.111 }} onBack={() => {}} />);

    expect(row("First 9 Average")).toHaveTextContent("111.11");
  });

  it("shows a whole win percentage without decimals", () => {
    render(<LifetimeStatsPage stats={{ ...NONE, gamesPlayed: 4, gamesWon: 2, winPercentage: 50, bestLeg: 12 }} onBack={() => {}} />);

    expect(row("Games Won")).toHaveTextContent("2 (50%)");
    expect(row("Best Leg (501 games only)")).toHaveTextContent("12");
  });

  it("has a Back at the top and another below the stats, as the histories do", async () => {
    const onBack = vi.fn();
    render(<LifetimeStatsPage stats={NONE} onBack={onBack} />);

    const backs = screen.getAllByRole("button", { name: "Back" });
    expect(backs).toHaveLength(2);
    // The first before the stats, the second after them.
    const stat = screen.getByText("Games Played");
    expect(backs[0]!.compareDocumentPosition(stat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(backs[1]!.compareDocumentPosition(stat) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    for (const back of backs) await userEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(2);
  });
});
