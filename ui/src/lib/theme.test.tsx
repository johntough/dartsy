import { act, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setTheme, useTheme } from "@/lib/theme";
import { THEME_KEY, THEME_SCRIPT } from "@/lib/theme-script";

const root = document.documentElement;

afterEach(() => {
  root.classList.remove("dark");
  root.style.colorScheme = "";
  vi.restoreAllMocks();
});

describe("theme", () => {
  it("is light until dark is chosen", () => {
    const { result } = renderHook(() => useTheme());
    expect(result.current[0]).toBe("light");
  });

  it("goes dark and back straight away, kept for the next visit", () => {
    const { result } = renderHook(() => useTheme());

    act(() => result.current[1]("dark"));
    expect(result.current[0]).toBe("dark");
    expect(root).toHaveClass("dark");
    expect(root.style.colorScheme).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");

    act(() => result.current[1]("light"));
    expect(result.current[0]).toBe("light");
    expect(root).not.toHaveClass("dark");
    expect(root.style.colorScheme).toBe("light");
    expect(localStorage.getItem(THEME_KEY)).toBe("light");
  });

  it("is light on the server, which can't know the device's choice", () => {
    setTheme("dark");
    const Theme = () => <p>{useTheme()[0]}</p>;
    expect(renderToString(<Theme />)).toBe("<p>light</p>");
  });

  it("stops following changes once it's gone", () => {
    const { result, unmount } = renderHook(() => useTheme());
    const seen = result.current[0];
    unmount();
    setTheme("dark");
    expect(result.current[0]).toBe(seen);
  });

  it("still changes when storage is refused", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("refused", "SecurityError");
    });
    setTheme("dark");
    expect(root).toHaveClass("dark");
  });

  describe("the head script", () => {
    // The inline script the layout renders, run as the browser would.
    const run = () => new Function(THEME_SCRIPT)();

    it("draws the page dark when dark was chosen", () => {
      localStorage.setItem(THEME_KEY, "dark");
      run();
      expect(root).toHaveClass("dark");
      expect(root.style.colorScheme).toBe("dark");
    });

    it("leaves it light otherwise, or when storage can't be read", () => {
      localStorage.setItem(THEME_KEY, "light");
      run();
      expect(root).not.toHaveClass("dark");

      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new DOMException("refused", "SecurityError");
      });
      expect(run).not.toThrow();
      expect(root).not.toHaveClass("dark");
    });
  });
});
