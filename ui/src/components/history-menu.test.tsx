import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import HistoryMenu from "@/components/history-menu";

describe("HistoryMenu", () => {
  it.each([
    ["Round The Board History", "onRoundTheBoardHistory"],
    ["Game History", "onGameHistory"],
    ["Back", "onBack"],
  ] as const)("%s calls %s", async (name, handler) => {
    const handlers = { onRoundTheBoardHistory: vi.fn(), onGameHistory: vi.fn(), onBack: vi.fn() };
    render(<HistoryMenu {...handlers} />);

    expect(screen.getByRole("heading", { name: "History" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name }));

    expect(handlers[handler]).toHaveBeenCalledOnce();
    for (const [other, fn] of Object.entries(handlers)) if (other !== handler) expect(fn).not.toHaveBeenCalled();
  });
});
