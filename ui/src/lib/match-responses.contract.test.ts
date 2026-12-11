import { beforeEach, describe, expect, it } from "vitest";
import { configureRequest, newMatch, profileUpdate } from "@/lib/match-requests";
import { readLifetimeStats, readMatch, readProfile } from "@/lib/match-responses";
import { normaliseRestored } from "@/lib/match-storage";
import { applyVisit } from "@/lib/visit";

/*
 * match-engine's real responses, read with the UI's readers. The responses come from match-engine's own handler and
 * services, over its in-memory test repositories, driven by the UI's own request bodies: so a field the server renames
 * or stops sending fails here, as does one the UI starts expecting that the server never sends. This imports
 * match-engine's code, so run `npm ci` in match-engine too (CI does).
 */

// handler.ts reads its configuration when it's loaded, so set it first; its real AWS clients are never called.
process.env.MATCH_COMPLETION_QUEUE_URL ??= "http://localhost:9324/000000000000/match-completion-queue.fifo";
process.env.COGNITO_DOMAIN ??= "auth.example.test";
process.env.AWS_REGION ??= "eu-west-2";
process.env.POWERTOOLS_LOG_LEVEL ??= "SILENT";
const { createHandler } = await import("../../../match-engine/src/handler");
const { MatchService } = await import("../../../match-engine/src/match-service");
const { UserService } = await import("../../../match-engine/src/user-service");
const { EMPTY_LIFETIME_STATS } = await import("../../../match-engine/src/user-repository");
const { apiEvent } = await import("../../../match-engine/test/events");
const { FakeMatchRepository, FakePublisher, FakeUserInfoClient, FakeUserRepository } = await import(
  "../../../match-engine/test/fakes"
);

const profile = { idpSubject: "sub-alice", name: "Alice", location: "GB" };
const config = { initialScore: 501, legs: 3, player2Name: "Bob", player2Subject: "user2_subject" };

let users: InstanceType<typeof FakeUserRepository>;
let handler: ReturnType<typeof createHandler>;

beforeEach(() => {
  users = new FakeUserRepository();
  handler = createHandler({
    matchService: new MatchService(new FakeMatchRepository(), new FakePublisher(), () => "m1"),
    userService: new UserService(users, new FakeUserInfoClient({ email: "alice@example.com", name: "Alice" })),
  });
});

/** Calls match-engine as the signed-in player; returns the body of a successful response, parsed if it's JSON. */
async function call(method: string, path: string, body?: unknown): Promise<unknown> {
  const response = await handler(apiEvent(method, path, { subject: profile.idpSubject, body }));
  expect(response.statusCode, `${method} ${path}`).toBeLessThan(300);
  const isJson = response.headers?.["content-type"] === "application/json";
  return isJson ? JSON.parse(response.body!) : response.body;
}

describe("match-engine's responses, read by the UI", () => {
  it("GET /user/me: a new user, then after a profile edit", async () => {
    expect(readProfile(await call("PUT", "/user/me"))).toEqual({
      idpSubject: "sub-alice",
      name: "Alice",
      email: "alice@example.com",
      location: null,
    });

    await call("PUT", "/user/me/profile", profileUpdate({ name: "Alice B", location: "GB" }));

    expect(readProfile(await call("GET", "/user/me"))).toMatchObject({ name: "Alice B", location: "GB" });
  });

  it("GET /user/me/lifetimeStats: before any match, and with stats", async () => {
    await call("PUT", "/user/me");
    expect(readLifetimeStats(await call("GET", "/user/me/lifetimeStats"))).toMatchObject({
      gamesPlayed: 0,
      winPercentage: 0,
      lifetimeAverage: 0,
      firstNineAverage: 0,
    });

    // As match-completion-service writes them, field names and all (the server's own list).
    const user = (await users.findById("sub-alice"))!;
    const stats = {
      ...EMPTY_LIFETIME_STATS,
      gamesPlayed: 4,
      gamesWon: 3,
      numberOfDartsThrown: 90,
      totalScore: 1503,
      firstNineScore: 600,
      firstNineDartsThrown: 27,
    };
    users.users.set("sub-alice", { ...user, lifetimeStats: stats });

    const read = readLifetimeStats(await call("GET", "/user/me/lifetimeStats"));
    expect(read).toMatchObject({ ...stats, winPercentage: 75 });
    expect(read.lifetimeAverage).toBeCloseTo(50.1);
    expect(read.firstNineAverage).toBeCloseTo(66.67);
  });

  it("GET /match/restore/{matchId}: a saved match comes back as the UI saved it", async () => {
    await call("PUT", "/user/me");
    expect(await call("POST", "/match/local/configure", configureRequest(profile, config))).toBe("m1");
    let match = newMatch("m1", profile, config);
    match = applyVisit(match, "player1", { kind: "score", score: 140 });
    match = applyVisit(match, "player2", { kind: "score", score: 100 });
    await call("PUT", "/match/local/m1/updateState", match);

    const restored = normaliseRestored(readMatch(await call("GET", "/match/restore/m1")));

    expect(restored).toEqual(match);
  });

  it("would catch a field the server stops sending", async () => {
    await call("PUT", "/user/me");
    const stats = (await call("GET", "/user/me/lifetimeStats")) as Record<string, unknown>;
    delete stats.gamesWon;

    expect(() => readLifetimeStats(stats)).toThrow();
  });
});
