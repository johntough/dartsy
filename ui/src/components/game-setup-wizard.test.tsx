import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { GameSetupWizard } from "@/components/game-setup-wizard";
import { ALICE } from "@/test/fakes";

function renderWizard(onSetupComplete = vi.fn(async () => {})) {
  const onCancel = vi.fn();
  render(<GameSetupWizard onSetupComplete={onSetupComplete} onCancel={onCancel} playerProfile={ALICE} />);
  return { onSetupComplete, onCancel };
}

const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const step = () => screen.getByText(/^Step \d of 4/).textContent;

describe("GameSetupWizard", () => {
  it("sets up a match against a bot of the chosen level", async () => {
    const { onSetupComplete } = renderWizard();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();

    await click("Play Against Bot");
    expect(step()).toBe("Step 2 of 4: Choose Bot Level");
    expect(screen.getByRole("radio", { checked: true })).toHaveAccessibleName(/^Level 3:/);
    await userEvent.click(screen.getByRole("radio", { name: /^Level 7:/ }));
    await click("Next");

    expect(step()).toBe("Step 3 of 4: Select Starting Score");
    await userEvent.click(screen.getByRole("tab", { name: "301" }));
    await click("Next");

    expect(step()).toBe("Step 4 of 4: Set Number of Legs");
    expect(screen.getByText("5")).toBeInTheDocument();
    await click("Start Game");

    expect(onSetupComplete).toHaveBeenCalledWith({
      player1Name: "Alice",
      player2Name: "Bot (Level 7)",
      player2Subject: "bot:7",
      initialScore: 301,
      legs: 5,
    });
  });

  it("sets up a local match, with player 2's name typed on the device's keyboard", async () => {
    const { onSetupComplete } = renderWizard();

    await click("Local 2 Player Game");
    expect(step()).toBe("Step 2 of 4: Enter Player Names");
    expect(screen.getByLabelText("Player 1")).toHaveValue("Alice");

    const player2 = screen.getByLabelText("Player 2");
    // A plain text field: the browser shows the native keyboard on touch devices, none on a desktop.
    expect(player2).not.toHaveAttribute("inputmode");
    expect(player2).toHaveAttribute("maxlength", "24");
    await click("Clear player 2 name");
    expect(player2).toHaveFocus();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    await userEvent.type(player2, "   ");
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    await userEvent.clear(player2);
    await userEvent.type(player2, " Bobx{Backspace} JR ");
    expect(player2).toHaveValue(" Bob JR ");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await click("Next");

    // Best of 1 to 31, odd numbers only.
    act(() => screen.getByRole("slider").focus());
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByText("7")).toBeInTheDocument();
    await userEvent.keyboard("{Home}");
    await click("Start Game");

    expect(onSetupComplete).toHaveBeenCalledWith({
      player1Name: "Alice",
      player2Name: "Bob JR",
      player2Subject: "user2_subject",
      initialScore: 501,
      legs: 1,
    });
  });

  it("goes to the next step when Enter is pressed in player 2's name, unless it is empty", async () => {
    renderWizard();
    await click("Local 2 Player Game");
    const player2 = screen.getByLabelText("Player 2");

    await userEvent.clear(player2);
    await userEvent.type(player2, "{Enter}");
    expect(step()).toBe("Step 2 of 4: Enter Player Names");

    await userEvent.type(player2, "Bob{Enter}");
    expect(step()).toMatch(/^Step 3 of 4/);
  });

  it("goes back a step, and cancels from the first", async () => {
    const { onCancel } = renderWizard();
    await click("Play Against Bot");

    await click("Back");
    expect(step()).toBe("Step 1 of 4: Choose Your Opponent");
    expect(screen.getByRole("button", { name: "Play Against Bot" })).toHaveAttribute("aria-pressed", "true");

    await click("Cancel");
    expect(onCancel).toHaveBeenCalled();
  });

  it("shows the match starting, and lets it be started again if creating it failed", async () => {
    let finish!: () => void;
    const onSetupComplete = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    renderWizard(onSetupComplete);
    await click("Play Against Bot");
    await click("Next");
    await click("Next");

    await click("Start Game");
    expect(screen.getByRole("button", { name: "Starting…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();

    await act(async () => finish());
    expect(screen.getByRole("button", { name: "Start Game" })).toBeEnabled();
  });
});
