import { vi } from "vitest";
import type { LifetimeStats, MatchData, PlayerProfile } from "@/lib/types";

/*
 * Stand-ins for what the hooks and components talk to: match-engine (through @/lib/auth), Amplify's sign-in and Hub,
 * and toasts. A test file mocks those modules with these, e.g.
 *
 *   vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
 *
 * and calls resetFakes() in beforeEach. The contract tests (match-requests.test.ts, match-responses.test.ts) check the
 * real API's shapes; this fake only has to answer the way it does, and fail when a test asks it to.
 */

export const MATCH_ENGINE_URL = "https://match-engine.test";

export const ALICE: PlayerProfile = { idpSubject: "sub-alice", name: "Alice", email: "alice@example.com", location: "GB" };

type Request = { method: string; path: string; body: unknown };
type Fault = { method: string; path: RegExp; result: number | "network" | Promise<void> };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export class FakeMatchEngine {
  user: PlayerProfile = { ...ALICE };
  /** Whether GET /user/me finds the user (a first sign-in isn't registered until PUT /user/me). */
  registered = true;
  matches = new Map<string, MatchData>();
  lifetimeStats: Omit<LifetimeStats, "winPercentage" | "lifetimeAverage"> = {
    gamesPlayed: 0,
    gamesWon: 0,
    oneHundredPlusScores: 0,
    oneHundredFortyPlusScores: 0,
    oneHundredEightyScores: 0,
    highestCheckout: 0,
    bestLeg: 0,
    numberOfDartsThrown: 0,
    totalScore: 0,
  };
  nextMatchId = "m1";
  /** Every request received, in order. */
  requests: Request[] = [];
  private faults: Fault[] = [];

  /** The next `times` requests matching `method` and `path` fail: with that status, or as a network error. */
  fail(method: string, path: RegExp, result: number | "network", times = 1): void {
    for (let i = 0; i < times; i++) this.faults.push({ method, path, result });
  }

  /** The next request matching `method` and `path` waits until the returned function is called, then is answered. */
  hold(method: string, path: RegExp): () => void {
    let release!: () => void;
    this.faults.push({ method, path, result: new Promise<void>((resolve) => (release = resolve)) });
    return () => release();
  }

  /** The match states sent with PUT /match/local/{id}/updateState, in order. */
  saves(): MatchData[] {
    return this.requests.filter((r) => /\/updateState$/.test(r.path)).map((r) => r.body as MatchData);
  }

  // A method, not an arrow property: resetFakes copies a fresh instance's fields onto `api`.
  async fetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
    const method = init.method ?? "GET";
    const path = String(input).replace(MATCH_ENGINE_URL, "");
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    this.requests.push({ method, path, body });

    const fault = this.faults.findIndex((f) => f.method === method && f.path.test(path));
    if (fault !== -1) {
      const [{ result }] = this.faults.splice(fault, 1);
      if (result === "network") throw new TypeError("Failed to fetch");
      if (typeof result === "number") return json({ message: "fault" }, result);
      await result;
    }
    return this.answer(method, path, body);
  }

  private answer(method: string, path: string, body: unknown): Response {
    const route = `${method} ${path}`;
    if (route === "GET /user/me") return this.registered ? json(this.user) : json({ message: "Not found" }, 404);
    if (route === "PUT /user/me") {
      this.registered = true;
      return json(this.user);
    }
    if (route === "PUT /user/me/profile") {
      Object.assign(this.user, body);
      return json(this.user);
    }
    if (route === "GET /user/me/lifetimeStats") return json(this.lifetimeStats);
    if (route === "POST /match/local/configure") {
      return new Response(this.nextMatchId, { status: 200, headers: { "content-type": "text/plain" } });
    }
    const update = path.match(/^\/match\/local\/([^/]+)\/updateState$/);
    if (method === "PUT" && update) {
      this.matches.set(update[1], body as MatchData);
      return new Response(null, { status: 204 });
    }
    const restore = path.match(/^\/match\/restore\/([^/]+)$/);
    if (method === "GET" && restore) {
      const match = this.matches.get(restore[1]);
      return match ? json(match) : json({ message: "Not found" }, 404);
    }
    return json({ message: `No route for ${route}` }, 500);
  }
}

export const api = new FakeMatchEngine();

/** The Amplify session: the access token getAccessToken returns, or an error it throws (a session it can't refresh). */
export const session: { token: string | undefined; error?: Error } = { token: "token" };

export const authModule = {
  MATCH_ENGINE_URL,
  USER_CHANNEL: "dartsy-user",
  RELOAD_USER: "reloadUser",
  getAccessToken: async () => {
    if (session.error) throw session.error;
    return session.token;
  },
  authFetch: (input: RequestInfo | URL, init?: RequestInit) => api.fetch(input, init),
};

type HubCapsule = { channel: string; payload: { event: string; data?: unknown } };
type HubListener = (capsule: HubCapsule) => void;

/** Amplify's Hub: listeners per channel. Dispatches synchronously, as the real one does. */
export const hub = {
  listeners: new Map<string, Set<HubListener>>(),
  listen(channel: string, listener: HubListener): () => void {
    const set = hub.listeners.get(channel) ?? new Set();
    hub.listeners.set(channel, set);
    set.add(listener);
    return () => set.delete(listener);
  },
  dispatch(channel: string, payload: HubCapsule["payload"]): void {
    for (const listener of [...(hub.listeners.get(channel) ?? [])]) listener({ channel, payload });
  },
  count(channel: string): number {
    return hub.listeners.get(channel)?.size ?? 0;
  },
};

export const utilsModule = { Hub: hub };

export const amplifyAuthModule = {
  signInWithRedirect: vi.fn(async (options?: unknown) => void options),
  signOut: vi.fn(async () => {}),
};

export type Toast = { title?: string; description?: string; variant?: string };

/** Every toast shown, in order. */
export const toasts: Toast[] = [];

// One function for the whole run, as the real module's is: hooks list it in their effects' dependencies.
const toast = (props: Toast) => {
  toasts.push(props);
  return { id: String(toasts.length), dismiss: () => {}, update: () => {} };
};

export const toastModule = { toast, useToast: () => ({ toast, toasts: [], dismiss: () => {} }) };

export function resetFakes(): void {
  Object.assign(api, new FakeMatchEngine());
  session.token = "token";
  session.error = undefined;
  hub.listeners.clear();
  amplifyAuthModule.signInWithRedirect.mockReset().mockResolvedValue(undefined);
  amplifyAuthModule.signOut.mockReset().mockResolvedValue(undefined);
  toasts.length = 0;
}
