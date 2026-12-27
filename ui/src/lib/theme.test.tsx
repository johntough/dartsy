import { act, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setTheme, useTheme } from "@/lib/theme";
import { DEVICE_IS_DARK, THEME_KEY, THEME_SCRIPT } from "@/lib/theme-script";

const root = document.documentElement;

/** The device's own dark mode, which can be turned on or off while the page is open. */
function deviceTheme(isDark: boolean) {
  const query = Object.assign(new EventTarget(), { matches: isDark });
  vi.spyOn(window, "matchMedia").mockImplementation((asked) => {
    expect(asked).toBe(DEVICE_IS_DARK);
    return query as unknown as MediaQueryList;
  });
  return (nowDark: boolean) => {
    query.matches = nowDark;
    query.dispatchEvent(new Event("change"));
  };
}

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

    it("draws the page light when light was chosen, on a dark device too", () => {
      deviceTheme(true);
      localStorage.setItem(THEME_KEY, "light");
      run();
      expect(root).not.toHaveClass("dark");
      expect(root.style.colorScheme).toBe("light");
    });

    it.each([true, false])("follows the device when nothing was chosen (dark: %s), and as it changes", (isDark) => {
      const change = deviceTheme(isDark);
      run();
      const { result } = renderHook(() => useTheme());
      expect(result.current[0]).toBe(isDark ? "dark" : "light");
      act(() => change(!isDark));
      expect(result.current[0]).toBe(isDark ? "light" : "dark");
      // Following isn't choosing.
      expect(localStorage.getItem(THEME_KEY)).toBeNull();
    });

    it("keeps to a choice when the device changes", () => {
      const change = deviceTheme(false);
      run();
      const { result } = renderHook(() => useTheme());
      act(() => result.current[1]("light"));
      act(() => change(true));
      expect(result.current[0]).toBe("light");
    });

    it("follows the device when storage can't be read", () => {
      deviceTheme(true);
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new DOMException("refused", "SecurityError");
      });
      run();
      expect(root).toHaveClass("dark");
    });
  });
});
