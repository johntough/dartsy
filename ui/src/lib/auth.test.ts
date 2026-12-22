import { beforeEach, describe, expect, it, vi } from "vitest";

const amplify = vi.hoisted(() => ({
  configure: vi.fn(),
  fetchAuthSession: vi.fn(),
}));

vi.mock("aws-amplify", () => ({ Amplify: { configure: amplify.configure } }));
vi.mock("aws-amplify/auth", () => ({ fetchAuthSession: amplify.fetchAuthSession }));
vi.mock("aws-amplify/auth/enable-oauth-listener", () => ({}));

const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => new Response("ok"));

beforeEach(() => {
  vi.resetModules();
  amplify.configure.mockReset();
  amplify.fetchAuthSession.mockReset();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

const signedInAs = (token: string | undefined) =>
  amplify.fetchAuthSession.mockResolvedValue({ tokens: token ? { accessToken: { toString: () => token } } : undefined });

describe("auth", () => {
  it("configures Amplify for Cognito's managed login in the browser only", async () => {
    await import("@/lib/auth");
    expect(amplify.configure).not.toHaveBeenCalled();

    vi.resetModules();
    vi.stubGlobal("window", {});
    await import("@/lib/auth");
    vi.unstubAllGlobals();

    expect(amplify.configure).toHaveBeenCalledWith(
      expect.objectContaining({
        Auth: { Cognito: expect.objectContaining({ loginWith: { oauth: expect.objectContaining({ responseType: "code" }) } }) },
      }),
      { ssr: false },
    );
  });

  it("sends the access token as a bearer token, keeping the caller's headers", async () => {
    signedInAs("abc");
    const { authFetch } = await import("@/lib/auth");

    await authFetch("https://api.test/user/me", { method: "PUT", headers: { "Content-Type": "application/json" } });

    const [url, init] = fetchMock.mock.calls[0];
    const headers = new Headers(init?.headers);
    expect(url).toBe("https://api.test/user/me");
    expect(init?.method).toBe("PUT");
    expect(headers.get("Authorization")).toBe("Bearer abc");
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  it("gives the ID token for live viewing's Event API, which doesn't take access tokens", async () => {
    const { getIdToken } = await import("@/lib/auth");
    amplify.fetchAuthSession.mockResolvedValue({ tokens: { idToken: { toString: () => "id-abc" } } });
    expect(await getIdToken()).toBe("id-abc");
    signedInAs(undefined);
    expect(await getIdToken()).toBeUndefined();
  });

  it("sends no Authorization header when signed out", async () => {
    signedInAs(undefined);
    const { authFetch, getAccessToken } = await import("@/lib/auth");

    expect(await getAccessToken()).toBeUndefined();
    await authFetch("https://api.test/user/me");

    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).has("Authorization")).toBe(false);
  });

  it("reads the user's Cognito groups from their access token, and none when there are none", async () => {
    const { getGroups } = await import("@/lib/auth");
    const withGroups = (groups: unknown) =>
      amplify.fetchAuthSession.mockResolvedValue({ tokens: { accessToken: { payload: { "cognito:groups": groups } } } });

    withGroups(["admins", "dartsy-live-viewing"]);
    expect(await getGroups()).toEqual(["admins", "dartsy-live-viewing"]);
    withGroups(["admins", 7]);
    expect(await getGroups()).toEqual(["admins"]);
    withGroups(undefined);
    expect(await getGroups()).toEqual([]);
    withGroups("dartsy-live-viewing");
    expect(await getGroups()).toEqual([]);
    signedInAs(undefined);
    expect(await getGroups()).toEqual([]);
  });
});
