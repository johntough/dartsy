import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import MatchMenu from "@/components/match-menu";

function renderMenu() {
  const handlers = {
    onToggleAverage: vi.fn(),
    onShowMatchStats: vi.fn(),
    onShowLifetimeStats: vi.fn(),
    onResetGame: vi.fn(),
    onLogout: vi.fn(),
  };
  render(<MatchMenu showAverage={false} {...handlers} />);
  return handlers;
}

const openMenu = () => userEvent.click(screen.getByRole("button", { name: "Menu" }));

describe("MatchMenu", () => {
  it.each([
    ["Match Stats", "onShowMatchStats"],
    ["Lifetime Stats", "onShowLifetimeStats"],
  ] as const)("opens %s and closes the menu", async (item, handler) => {
    const handlers = renderMenu();
    await openMenu();

    await userEvent.click(screen.getByRole("button", { name: item }));

    expect(handlers[handler]).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog", { name: "Match menu" })).toBeNull();
  });

  it("switches the averages on", async () => {
    const { onToggleAverage } = renderMenu();
    await openMenu();

    await userEvent.click(screen.getByRole("switch", { name: "Show averages" }));

    expect(onToggleAverage).toHaveBeenCalledOnce();
  });

  it.each([
    ["End Game", "End the game?", "End game", "onResetGame"],
    ["Logout", "Log out?", "Log out", "onLogout"],
  ] as const)("asks before %s ends the match", async (item, question, confirm, handler) => {
    const handlers = renderMenu();
    await openMenu();
    await userEvent.click(screen.getByRole("button", { name: item }));

    expect(screen.getByRole("alertdialog", { name: question })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(handlers[handler]).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();

    await openMenu();
    await userEvent.click(screen.getByRole("button", { name: item }));
    await userEvent.click(screen.getByRole("button", { name: confirm }));
    expect(handlers[handler]).toHaveBeenCalledOnce();
  });
});
