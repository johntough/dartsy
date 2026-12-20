import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Dartboard, { doubleState } from "@/components/dartboard";

const doubleOf = (container: HTMLElement, number: number) =>
  container.querySelector(`[data-number="${number}"] [data-double]`)!.getAttribute("data-double");

describe("Dartboard", () => {
  it("shows the target, the doubles hit and those to come", () => {
    const { container } = render(<Dartboard target={4} doublesHit={3} />);

    expect(screen.getByRole("img", { name: "Dartboard: aiming at double 4" })).toBeInTheDocument();
    expect([1, 2, 3].map((n) => doubleOf(container, n))).toEqual(["done", "done", "done"]);
    expect(doubleOf(container, 4)).toBe("target");
    expect([5, 20].map((n) => doubleOf(container, n))).toEqual(["todo", "todo"]);
  });

  it("colours a hit double's whole segment green, a shade per ring, and the target's amber", () => {
    const { container } = render(<Dartboard target={2} doublesHit={1} />);
    const fills = (number: number) =>
      [...container.querySelectorAll(`[data-number="${number}"] [data-ring]`)].map(
        (ring) => `${ring.getAttribute("data-ring")}:${ring.getAttribute("class")!.match(/fill-[a-z]+-\d+/)![0]}`,
      );

    expect(fills(1)).toEqual(["single:fill-emerald-200", "treble:fill-emerald-400", "single:fill-emerald-200", "double:fill-emerald-600"]);
    expect(fills(2)).toEqual(["single:fill-amber-200", "treble:fill-amber-300", "single:fill-amber-200", "double:fill-amber-400"]);
    // 20 and 4: still to come, in the board's own black and white.
    expect(fills(20)).toEqual(["single:fill-slate-800", "treble:fill-slate-600", "single:fill-slate-800", "double:fill-slate-500"]);
    expect(fills(4)).toEqual(["single:fill-stone-200", "treble:fill-stone-400", "single:fill-stone-200", "double:fill-slate-500"]);
    expect(container.querySelector('[data-number="1"]')).toHaveAttribute("data-segment", "done");
  });

  it("draws all 20 segments, numbered", () => {
    const { container } = render(<Dartboard target={1} doublesHit={0} />);

    expect(container.querySelectorAll("[data-double]")).toHaveLength(20);
    expect([...container.querySelectorAll("text")].map((t) => t.textContent)).toContain("20");
  });

  it("shows every double done once the game is finished", () => {
    const { container } = render(<Dartboard target={null} doublesHit={20} />);

    expect(screen.getByRole("img", { name: "Dartboard: every double hit" })).toBeInTheDocument();
    expect(new Set([...container.querySelectorAll("[data-double]")].map((d) => d.getAttribute("data-double")))).toEqual(
      new Set(["done"]),
    );
  });

  it("shows the doubles missed in red, apart from those hit", () => {
    const { container } = render(<Dartboard target={4} doublesHit={3} missed={[2]} />);

    expect([1, 2, 3, 4, 5].map((n) => doubleOf(container, n))).toEqual(["done", "missed", "done", "target", "todo"]);
    expect(container.querySelector('[data-number="2"] [data-double]')).toHaveClass("fill-red-600");
  });

  it("lights the bullseye as the target", () => {
    const { container, rerender } = render(<Dartboard target="bullseye" doublesHit={20} />);
    const bullseye = () => container.querySelector("[data-bullseye]")!.getAttribute("data-bullseye");

    expect(screen.getByRole("img", { name: "Dartboard: aiming at the bullseye" })).toBeInTheDocument();
    expect(bullseye()).toBe("target");
    rerender(<Dartboard target={20} doublesHit={19} />);
    expect(bullseye()).toBe("todo");
  });

  it("doubleState: the target, then hit or not", () => {
    expect(doubleState(7, 7, 6)).toBe("target");
    expect(doubleState(6, 7, 6)).toBe("done");
    expect(doubleState(8, 7, 6)).toBe("todo");
    expect(doubleState(20, null, 20)).toBe("done");
  });
});
