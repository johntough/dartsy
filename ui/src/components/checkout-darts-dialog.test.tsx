import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import CheckoutDartsDialog from "@/components/checkout-darts-dialog";

function renderDialog(score: number, isOpen = true) {
  const handlers = { onDartsSelected: vi.fn(), onCancel: vi.fn() };
  render(<CheckoutDartsDialog isOpen={isOpen} score={score} {...handlers} />);
  return handlers;
}

const dartButtons = () =>
  screen.queryAllByRole("button").map((b) => b.textContent).filter((text) => text?.includes("Dart"));

describe("CheckoutDartsDialog", () => {
  it("shows nothing while closed", () => {
    renderDialog(40, false);

    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it.each([
    [40, ["1 Dart", "2 Darts", "3 Darts"]],
    // The bull is a double: it used to offer only 2 or 3.
    [50, ["1 Dart", "2 Darts", "3 Darts"]],
    [100, ["2 Darts", "3 Darts"]],
    // No two darts make 105: it used to offer 2.
    [105, ["3 Darts"]],
    [170, ["3 Darts"]],
  ])("offers only the dart counts a %i checkout could have taken", (score, offered) => {
    renderDialog(score);

    expect(screen.getByRole("alertdialog")).toHaveTextContent(`How many darts did you use for the ${score} checkout?`);
    expect(dartButtons()).toEqual(offered);
  });

  it("sends the darts chosen", async () => {
    const { onDartsSelected } = renderDialog(100);

    await userEvent.click(screen.getByRole("button", { name: "2 Darts" }));

    // Closing the dialog then calls onCancel too, which only clears the checkout that's just been applied.
    expect(onDartsSelected).toHaveBeenCalledWith(2);
  });

  it("can be cancelled", async () => {
    const { onDartsSelected, onCancel } = renderDialog(100);

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onCancel).toHaveBeenCalled();
    expect(onDartsSelected).not.toHaveBeenCalled();
  });
});
