import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import MatchMenu from "@/components/match-menu";

function renderMenu() {
  const handlers = {
    onToggleAverage: vi.fn(),
    onShowMatchStats: vi.fn(),
    onResetGame: vi.fn(),
    onLogout: vi.fn(),
  };
  render(<MatchMenu showAverage={false} {...handlers} />);
  return handlers;
}

const openMenu = () => userEvent.click(screen.getByRole("button", { name: "Menu" }));

describe("MatchMenu", () => {
  it("opens Match Stats and closes the menu", async () => {
    const handlers = renderMenu();
    await openMenu();

    await userEvent.click(screen.getByRole("button", { name: "Match Stats" }));

    expect(handlers.onShowMatchStats).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog", { name: "Match menu" })).toBeNull();
  });

  it("offers only the match's own actions: no lifetime stats or game history mid-match", async () => {
    renderMenu();
    await openMenu();

    const menu = within(screen.getByRole("dialog", { name: "Match menu" }));
    expect(menu.getAllByRole("button").map((item) => item.textContent?.trim())).toEqual([
      "Match Stats",
      "End Game",
      "Logout",
      "Close",
    ]);
    expect(menu.getByRole("switch", { name: "Show averages" })).toBeInTheDocument();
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
