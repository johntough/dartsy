import { newMatch } from "@/lib/match-requests";
import type { LifetimeStats, MatchConfigRequest, MatchData, PlayerProfile } from "@/lib/types";

/*
 * A fake match-engine, answering the UI's requests from memory: for the hook and component tests (through
 * src/test/fakes.ts) and the Playwright tests (e2e/, through page.route). Imports nothing test-runner specific, so both
 * can load it. The contract tests (src/lib/*.contract.test.ts) check the real API's shapes; this only has to answer the
 * way it does, and fail when a test asks it to.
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
  lifetimeStats: Omit<LifetimeStats, "winPercentage" | "lifetimeAverage" | "firstNineAverage"> = {
    gamesPlayed: 0,
    gamesWon: 0,
    oneHundredPlusScores: 0,
    oneHundredFortyPlusScores: 0,
    oneHundredEightyScores: 0,
    highestCheckout: 0,
    bestLeg: 0,
    numberOfDartsThrown: 0,
    totalScore: 0,
    firstNineScore: 0,
    firstNineDartsThrown: 0,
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
      // Stored as soon as it's created, as match-engine stores it: a refresh before the first save restores it.
      const request = body as MatchConfigRequest;
      this.matches.set(
        this.nextMatchId,
        newMatch(
          this.nextMatchId,
          { idpSubject: this.user.idpSubject, name: request.initiatorUserName, location: request.initiatorUserLocation },
          {
            initialScore: request.initialStartingScore,
            legs: request.totalLegs,
            player2Name: request.challengedUserName,
            player2Subject: request.challengedUserSubject,
          },
        ),
      );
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
