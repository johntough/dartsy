import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The Content-Security-Policy on every page (Cognito spec, D10): tokens are held in the browser, so it's what makes an
 * injected script hard to run. The config is read when the module loads, so each test imports it afresh.
 */

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_MATCH_ENGINE_URL", "https://api.dartsy.test/prod");
  vi.stubEnv("NEXT_PUBLIC_COGNITO_DOMAIN", "auth.dartsy.test");
  vi.stubEnv("NEXT_PUBLIC_COGNITO_USER_POOL_ID", "eu-west-2_AbC123");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("CSP_MODE", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function respond() {
  const { proxy } = await import("@/proxy");
  return proxy(new NextRequest("https://www.dartsy.test/"));
}

/** The policy's directives, by name. */
function directives(policy: string | null): Record<string, string[]> {
  return Object.fromEntries(
    (policy ?? "").split(";").map((d) => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values]),
  );
}

describe("proxy", () => {
  it("is enforced, unless CSP_MODE=report-only", async () => {
    const enforced = await respond();
    expect(enforced.headers.get("Content-Security-Policy")).not.toBeNull();
    expect(enforced.headers.get("Content-Security-Policy-Report-Only")).toBeNull();

    // The value the setting had before enforcing became the default: still enforced.
    vi.stubEnv("CSP_MODE", "enforce");
    expect((await respond()).headers.get("Content-Security-Policy")).not.toBeNull();

    vi.stubEnv("CSP_MODE", "report-only");
    const reported = await respond();
    expect(reported.headers.get("Content-Security-Policy-Report-Only")).not.toBeNull();
    expect(reported.headers.get("Content-Security-Policy")).toBeNull();
  });

  it("only runs scripts from the site or with this response's nonce", async () => {
    const policy = directives((await respond()).headers.get("Content-Security-Policy"));
    const nonce = policy["script-src"].find((value) => value.startsWith("'nonce-"));

    expect(policy["script-src"]).toEqual(["'self'", nonce, "'strict-dynamic'"]);
    expect(policy["object-src"]).toEqual(["'none'"]);
    expect(policy["base-uri"]).toEqual(["'self'"]);
    expect(policy["frame-ancestors"]).toEqual(["'none'"]);
    expect(policy["default-src"]).toEqual(["'self'"]);
  });

  it("allows eval for React refresh in development only", async () => {
    vi.stubEnv("NODE_ENV", "development");

    const policy = directives((await respond()).headers.get("Content-Security-Policy"));

    expect(policy["script-src"]).toContain("'unsafe-eval'");
  });

  it("connects only to the site, match-engine, and Cognito's sign-in and token endpoints", async () => {
    const policy = directives((await respond()).headers.get("Content-Security-Policy"));

    expect(policy["connect-src"]).toEqual([
      "'self'",
      "https://api.dartsy.test",
      "https://auth.dartsy.test",
      "https://cognito-idp.eu-west-2.amazonaws.com",
    ]);
  });

  it("connects to live viewing's WebSocket when there's an Event API (tournament-live-viewing, D16)", async () => {
    vi.stubEnv("NEXT_PUBLIC_LIVE_EVENTS_HTTP_HOST", "abc.appsync-api.eu-west-2.amazonaws.com");
    vi.stubEnv("NEXT_PUBLIC_LIVE_EVENTS_REALTIME_HOST", "abc.appsync-realtime-api.eu-west-2.amazonaws.com");

    const policy = directives((await respond()).headers.get("Content-Security-Policy"));

    expect(policy["connect-src"]).toContain("wss://abc.appsync-realtime-api.eu-west-2.amazonaws.com");
    expect(policy["connect-src"]).toHaveLength(5);
  });

  it("leaves out the Cognito domain when none is configured (local development)", async () => {
    vi.stubEnv("NEXT_PUBLIC_COGNITO_DOMAIN", "");

    const policy = directives((await respond()).headers.get("Content-Security-Policy"));

    expect(policy["connect-src"]).toEqual(["'self'", "https://api.dartsy.test", "https://cognito-idp.eu-west-2.amazonaws.com"]);
  });

  it("uses a fresh nonce for each request, and passes it to Next to put on its own scripts", async () => {
    const { proxy } = await import("@/proxy");
    const first = proxy(new NextRequest("https://www.dartsy.test/"));
    const second = proxy(new NextRequest("https://www.dartsy.test/"));
    const nonceOf = (response: Response) =>
      directives(response.headers.get("Content-Security-Policy"))["script-src"][1];

    expect(nonceOf(first)).toMatch(/^'nonce-[A-Za-z0-9+/=]{20,}'$/);
    expect(nonceOf(first)).not.toBe(nonceOf(second));
    // NextResponse.next passes the request headers on as x-middleware-request-*.
    expect(first.headers.get("x-middleware-request-x-nonce")).toBe(nonceOf(first).slice(7, -1));
  });

  it("sets the other security headers", async () => {
    const response = await respond();

    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });

  it("allows no other site's fonts or styles", async () => {
    const policy = directives((await respond()).headers.get("Content-Security-Policy"));
    expect(policy["font-src"]).toEqual(["'self'"]);
    expect(policy["style-src"]).toEqual(["'self'", "'unsafe-inline'"]);
  });
});
