import { beforeEach, expect, it, vi } from "vitest";
import { RETURNING_CLASS, SESSION_SCRIPT } from "@/lib/session-script";

const isReturning = () => {
  // As the browser runs it, from the page's head.
  new Function(SESSION_SCRIPT)();
  return document.documentElement.classList.contains(RETURNING_CLASS);
};

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  document.documentElement.className = "";
  window.history.replaceState(null, "", "/");
});

it("leaves the welcome page showing for someone who has never signed in", () => {
  localStorage.setItem("dartsy-theme", "dark");
  expect(isReturning()).toBe(false);
});

it("marks a browser with a stored session", () => {
  localStorage.setItem("CognitoIdentityServiceProvider.client.LastAuthUser", "alice");
  expect(isReturning()).toBe(true);
});

it("marks one that's just back from signing in", () => {
  window.history.replaceState(null, "", "/?code=abc&state=def");
  expect(isReturning()).toBe(true);
});

it("takes refused storage as nobody signed in", () => {
  vi.stubGlobal("localStorage", {
    get length(): number {
      throw new Error("refused");
    },
  });
  expect(isReturning()).toBe(false);
  vi.unstubAllGlobals();
});
