import { describe, expect, it, vi } from "vitest";
import { navigate, TOURNAMENTS_HOME } from "@/lib/navigate";

describe("navigate", () => {
  it("loads the page at the path", () => {
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign });

    navigate(TOURNAMENTS_HOME);

    expect(assign).toHaveBeenCalledWith("/?view=tournaments");
  });
});
