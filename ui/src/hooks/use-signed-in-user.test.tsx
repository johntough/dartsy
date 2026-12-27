import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { useSignedInUser } from "@/hooks/use-signed-in-user";
import type { PlayerProfile } from "@/lib/types";
import { ALICE, api, hub, resetFakes, session, toasts } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);

let setIsLoggedIn: Mock<(value: boolean) => void>;
let setProfile: Mock<(profile: PlayerProfile) => void>;

beforeEach(() => {
  resetFakes();
  setIsLoggedIn = vi.fn();
  setProfile = vi.fn();
});

const mount = () => renderHook(() => useSignedInUser(setIsLoggedIn, setProfile));

describe("useSignedInUser", () => {
  it("shows signed out when there's no session, without asking match-engine", async () => {
    session.token = undefined;

    mount();

    await waitFor(() => expect(setIsLoggedIn).toHaveBeenCalledWith(false));
    expect(api.requests).toEqual([]);
    expect(setProfile).not.toHaveBeenCalled();
  });

  it("says when it's known who's signed in: once they're loaded, or can't be", async () => {
    const release = api.hold("GET", /^\/user\/me$/);
    const { result, unmount } = mount();
    await waitFor(() => expect(api.requests).toHaveLength(1));
    expect(result.current).toBe(false);
    release();
    await waitFor(() => expect(result.current).toBe(true));
    unmount();

    api.fail("GET", /^\/user\/me$/, 500);
    const failed = mount();
    await waitFor(() => expect(failed.result.current).toBe(true));
  });

  it("loads a registered user's profile", async () => {
    mount();

    await waitFor(() => expect(setIsLoggedIn).toHaveBeenCalledWith(true));
    expect(setProfile).toHaveBeenCalledWith(ALICE);
    expect(api.requests.map((r) => `${r.method} ${r.path}`)).toEqual(["GET /user/me"]);
  });

  it("registers a user signing in for the first time", async () => {
    api.registered = false;

    mount();

    await waitFor(() => expect(setIsLoggedIn).toHaveBeenCalledWith(true));
    expect(api.requests.map((r) => `${r.method} ${r.path}`)).toEqual(["GET /user/me", "PUT /user/me"]);
  });

  it.each([500, "network"] as const)("shows signed out, and says why, when the profile can't be loaded (%s)", async (failure) => {
    api.fail("GET", /^\/user\/me$/, failure);

    mount();

    await waitFor(() => expect(setIsLoggedIn).toHaveBeenCalledWith(false));
    expect(setProfile).not.toHaveBeenCalled();
    expect(toasts.at(-1)?.title).toBe("Couldn't Load Your Profile");
  });

  it("loads the user again when asked to (Login with a session already in place)", async () => {
    api.fail("GET", /^\/user\/me$/, 500);
    mount();
    await waitFor(() => expect(setIsLoggedIn).toHaveBeenLastCalledWith(false));

    act(() => hub.dispatch("dartsy-user", { event: "reloadUser" }));

    await waitFor(() => expect(setIsLoggedIn).toHaveBeenLastCalledWith(true));
  });

  it("follows Amplify's sign-in and sign-out events", async () => {
    session.token = undefined;
    mount();
    await waitFor(() => expect(setIsLoggedIn).toHaveBeenLastCalledWith(false));

    // Back from Cognito: the code exchange finishes after the first render.
    session.token = "token";
    act(() => hub.dispatch("auth", { event: "signInWithRedirect" }));
    await waitFor(() => expect(setIsLoggedIn).toHaveBeenLastCalledWith(true));

    act(() => hub.dispatch("auth", { event: "signedOut" }));
    expect(setIsLoggedIn).toHaveBeenLastCalledWith(false);

    setIsLoggedIn.mockClear();
    act(() => hub.dispatch("auth", { event: "signInWithRedirect_failure", data: new Error("denied") }));
    expect(setIsLoggedIn).toHaveBeenCalledWith(false);

    act(() => hub.dispatch("auth", { event: "tokenRefresh" }));
    expect(setIsLoggedIn).toHaveBeenCalledTimes(1);
  });

  it("subscribes once, and stops listening when unmounted", async () => {
    const { rerender, unmount } = mount();
    rerender();
    expect(hub.count("auth")).toBe(1);
    expect(hub.count("dartsy-user")).toBe(1);

    unmount();

    expect(hub.count("auth")).toBe(0);
    expect(hub.count("dartsy-user")).toBe(0);
  });
});
