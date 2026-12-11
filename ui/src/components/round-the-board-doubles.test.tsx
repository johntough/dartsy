import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import RoundTheBoardDoubles from "@/components/round-the-board-doubles";

const bodyRows = () =>
  within(screen.getByRole("table", { name: "Darts and success rate at each double" })).getAllByRole("row").slice(1);

describe("RoundTheBoardDoubles", () => {
  it("has a row for each double hit: its darts and success rate", () => {
    render(<RoundTheBoardDoubles completed={[3, 1, 8]} />);

    expect(bodyRows().map((row) => row.textContent)).toEqual(["D1333.3%", "D21100.0%", "D3812.5%"]);
    expect(within(bodyRows()[2]!).getByRole("rowheader")).toHaveTextContent("D3");
    expect(bodyRows().some((row) => row.hasAttribute("aria-current"))).toBe(false);
  });

  it("ends with the double being thrown at, and its misses so far, marked as the current one", () => {
    render(<RoundTheBoardDoubles completed={[3, 1]} current={4} />);

    const current = bodyRows()[2]!;
    expect(bodyRows()).toHaveLength(3);
    expect(current).toHaveTextContent("D34Throwing");
    expect(current).toHaveAttribute("aria-current", "step");
    expect(current).toHaveClass("bg-amber-100");
  });

  it("at the start, has only double 1, with no darts yet", () => {
    render(<RoundTheBoardDoubles completed={[]} current={0} />);

    expect(bodyRows().map((row) => row.textContent)).toEqual(["D10Throwing"]);
  });
});
