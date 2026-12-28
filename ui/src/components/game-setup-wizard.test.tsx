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
    // Choosing an opponent goes on: the first step has no Back or Next.
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();

    await click(/^The bot/);
    expect(step()).toBe("Step 2 of 4: Bot level");
    expect(screen.getByRole("radio", { checked: true })).toHaveAccessibleName(/^Level 3:/);
    await userEvent.click(screen.getByRole("radio", { name: /^Level 7:/ }));
    await click("Next");

    expect(step()).toBe("Step 3 of 4: Starting score");
    await userEvent.click(screen.getByRole("tab", { name: "301" }));
    await click("Next");

    expect(step()).toBe("Step 4 of 4: Legs");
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

  it("chooses the bot's level with the arrow keys, with one stop for Tab", async () => {
    renderWizard();
    await click(/^The bot/);
    const level = (n: number) => screen.getByRole("radio", { name: new RegExp(`^Level ${n}:`) });

    await userEvent.tab();
    while (document.activeElement?.getAttribute("role") !== "radio") await userEvent.tab();
    expect(level(3)).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    expect(level(5)).toHaveFocus();
    expect(level(5)).toBeChecked();
    await userEvent.keyboard("{ArrowUp}{ArrowLeft}{ArrowUp}{ArrowUp}{ArrowUp}");
    // Round to the other end, and back.
    expect(level(10)).toBeChecked();
    await userEvent.keyboard("{ArrowDown}");
    expect(level(1)).toBeChecked();
    // Not as part of a shortcut.
    await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    expect(level(1)).toBeChecked();

    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Back" })).toHaveFocus();
  });

  it("sets up a local match, with player 2's name typed on the device's keyboard", async () => {
    const { onSetupComplete } = renderWizard();

    await click(/^Someone here/);
    expect(step()).toBe("Step 2 of 4: Players");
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
    await click(/^Someone here/);
    const player2 = screen.getByLabelText("Player 2");

    await userEvent.clear(player2);
    await userEvent.type(player2, "{Enter}");
    expect(step()).toBe("Step 2 of 4: Players");

    await userEvent.type(player2, "Bob{Enter}");
    expect(step()).toMatch(/^Step 3 of 4/);
  });

  it("goes back a step, with the choice made marked, and cancels from any", async () => {
    const { onCancel } = renderWizard();
    await click(/^The bot/);

    await click("Back");
    expect(step()).toBe("Step 1 of 4: Opponent");
    expect(screen.getByRole("button", { name: /^The bot/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /^Someone here/ })).toHaveAttribute("aria-pressed", "false");

    await click("Cancel");
    await click(/^Someone here/);
    await click("Cancel");
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("shows the match starting, and lets it be started again if creating it failed", async () => {
    let finish!: () => void;
    const onSetupComplete = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    renderWizard(onSetupComplete);
    await click(/^The bot/);
    await click("Next");
    await click("Next");

    await click("Start Game");
    expect(screen.getByRole("button", { name: "Starting…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();

    await act(async () => finish());
    expect(screen.getByRole("button", { name: "Start Game" })).toBeEnabled();
  });
});
