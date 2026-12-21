import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

// Radix measures elements (the slider, popper content) with ResizeObserver, which happy-dom doesn't have.
class NoopResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= NoopResizeObserver as unknown as typeof ResizeObserver;
// The score history keeps its newest row in view.
Element.prototype.scrollIntoView ??= () => {};

beforeEach(() => {
  localStorage.clear();
  // Dark mode is a class on <html>, which outlives each test's render.
  document.documentElement.classList.remove("dark");
  // The app logs expected failures (a save that fails, a match that can't be restored); tests check what the user sees.
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
