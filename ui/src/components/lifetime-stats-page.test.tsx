import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
    render(<LifetimeStatsPage stats={NONE} />);

    expect(row("Games Won")).toHaveTextContent("0 (0%)");
    expect(row("Highest Checkout")).toHaveTextContent("-");
    expect(row("Best Leg (501 games only)")).toHaveTextContent("-");
    expect(row("Lifetime Average")).toHaveTextContent("-");
    expect(row("First 9 Average")).toHaveTextContent("-");
    expect(row("Checkout %")).toHaveTextContent("-");
  });

  it("shows the checkout % to one place, with the doubles hit and darts at a double", () => {
    render(<LifetimeStatsPage stats={{ ...NONE, doublesHit: 2, dartsAtDouble: 6 }} />);

    expect(row("Checkout %")).toHaveTextContent("33.3% (2/6)");
  });

  it("shows the first 9 average to two places", () => {
    render(<LifetimeStatsPage stats={{ ...NONE, firstNineScore: 1000, firstNineDartsThrown: 27, firstNineAverage: 111.111 }} />);

    expect(row("First 9 Average")).toHaveTextContent("111.11");
  });

  it("shows a whole win percentage without decimals", () => {
    render(<LifetimeStatsPage stats={{ ...NONE, gamesPlayed: 4, gamesWon: 2, winPercentage: 50, bestLeg: 12 }} />);

    expect(row("Games Won")).toHaveTextContent("2 (50%)");
    expect(row("Best Leg (501 games only)")).toHaveTextContent("12");
  });

  it("has no Back, as the Stats tab's first screen, and shows what's given below the stats", () => {
    render(
      <LifetimeStatsPage stats={NONE}>
        <button>Game History</button>
      </LifetimeStatsPage>,
    );

    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Game History"]);
  });
});
