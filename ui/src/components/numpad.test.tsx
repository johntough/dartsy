import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Numpad from "@/components/numpad";

function renderNumpad(props: Partial<Parameters<typeof Numpad>[0]> = {}) {
  const handlers = { onNumberPress: vi.fn(), onDelete: vi.fn(), onSubmit: vi.fn() };
  render(<Numpad currentValue="" disabled={false} {...handlers} {...props} />);
  return handlers;
}

describe("Numpad", () => {
  it("sends each digit pressed", async () => {
    const { onNumberPress } = renderNumpad();

    for (const digit of "1234567890") await userEvent.click(screen.getByRole("button", { name: digit }));

    expect(onNumberPress.mock.calls.map(([digit]) => digit).join("")).toBe("1234567890");
  });

  it("only deletes and enters once something's typed", async () => {
    const empty = renderNumpad();
    expect(screen.getByRole("button", { name: "Delete last digit" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Enter score" })).toBeDisabled();
    expect(empty.onSubmit).not.toHaveBeenCalled();
  });

  it("deletes and enters", async () => {
    const { onDelete, onSubmit } = renderNumpad({ currentValue: "6" });

    await userEvent.click(screen.getByRole("button", { name: "Delete last digit" }));
    await userEvent.click(screen.getByRole("button", { name: "Enter score" }));

    expect(onDelete).toHaveBeenCalledOnce();
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("disables every key while no score can be entered", () => {
    renderNumpad({ currentValue: "6", disabled: true });

    for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
  });
});
