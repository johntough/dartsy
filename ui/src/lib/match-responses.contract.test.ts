import { beforeEach, describe, expect, it } from "vitest";
import { configureRequest, newMatch, profileUpdate } from "@/lib/match-requests";
import {
  readLifetimeStats,
  readMatch,
  readMatchHistoryDetail,
  readMatchHistoryPage,
  readProfile,
  readRoundTheBoardHistoryPage,
} from "@/lib/match-responses";
import { normaliseRestored } from "@/lib/match-storage";
import { DOUBLES, hit, miss, newGame, roundTheBoardRequest, totalDarts } from "@/lib/round-the-board";
import { applyVisit } from "@/lib/visit";

/*
 * match-engine's real responses, read with the UI's readers. The responses come from match-engine's own handler and
 * services, over its in-memory test repositories, driven by the UI's own request bodies: so a field the server renames
 * or stops sending fails here, as does one the UI starts expecting that the server never sends. This imports
 * match-engine's and match-completion-service's code, so run `npm ci` in both of those too (CI does).
 */

// handler.ts reads its configuration when it's loaded, so set it first; its real AWS clients are never called.
process.env.MATCH_COMPLETION_QUEUE_URL ??= "http://localhost:9324/000000000000/match-completion-queue.fifo";
process.env.ROUND_THE_BOARD_QUEUE_URL ??= "http://localhost:9324/000000000000/round-the-board-complete.fifo";
process.env.COGNITO_DOMAIN ??= "auth.example.test";
process.env.AWS_REGION ??= "eu-west-2";
process.env.POWERTOOLS_LOG_LEVEL ??= "SILENT";
const { createHandler } = await import("../../../match-engine/src/handler");
const { MatchService } = await import("../../../match-engine/src/match-service");
const { MatchHistoryService } = await import("../../../match-engine/src/match-history");
const { UserService } = await import("../../../match-engine/src/user-service");
const { RoundTheBoardService } = await import("../../../match-engine/src/round-the-board");
const { RoundTheBoardHistoryService } = await import("../../../match-engine/src/round-the-board-history");
const { EMPTY_LIFETIME_STATS } = await import("../../../match-engine/src/user-repository");
const { apiEvent } = await import("../../../match-engine/test/events");
const {
  FakeMatchHistoryRepository,
  FakeMatchRepository,
  FakePublisher,
  FakeRoundTheBoardHistoryRepository,
  FakeRoundTheBoardPublisher,
  FakeUserInfoClient,
  FakeUserRepository,
} = await import("../../../match-engine/test/fakes");
// What match-completion-service makes of the completed match match-engine publishes: the item it stores in the history.
const { MatchStateSchema: CompletedMatchSchema } = await import("../../../match-completion-service/src/match-state");
const { toHistoryItem } = await import("../../../match-completion-service/src/match-history");
// And what it makes of a finished Round the Board game.
const { RoundTheBoardMessageSchema, toRoundTheBoardItem, updateBestInput } = await import(
  "../../../match-completion-service/src/round-the-board"
);

const profile = { idpSubject: "sub-alice", name: "Alice", location: "GB" };
const config = { initialScore: 501, legs: 3, player2Name: "Bob", player2Subject: "user2_subject" };

let users: InstanceType<typeof FakeUserRepository>;
let publisher: InstanceType<typeof FakePublisher>;
let history: InstanceType<typeof FakeMatchHistoryRepository>;
let roundTheBoard: InstanceType<typeof FakeRoundTheBoardPublisher>;
let roundTheBoardHistory: InstanceType<typeof FakeRoundTheBoardHistoryRepository>;
let handler: ReturnType<typeof createHandler>;

beforeEach(() => {
  users = new FakeUserRepository();
  publisher = new FakePublisher();
  history = new FakeMatchHistoryRepository();
  roundTheBoard = new FakeRoundTheBoardPublisher();
  roundTheBoardHistory = new FakeRoundTheBoardHistoryRepository();
  handler = createHandler({
    matchService: new MatchService(new FakeMatchRepository(), publisher, () => "m1"),
    userService: new UserService(users, new FakeUserInfoClient({ email: "alice@example.com", name: "Alice" })),
    matchHistoryService: new MatchHistoryService(history),
    roundTheBoardService: new RoundTheBoardService(roundTheBoard),
    roundTheBoardHistoryService: new RoundTheBoardHistoryService(roundTheBoardHistory),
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
      dartsAtDouble: 12,
      doublesHit: 4,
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
    match = applyVisit(match, "player1", { kind: "score", score: 140, dartsAtDouble: 0 });
    match = applyVisit(match, "player2", { kind: "score", score: 100, dartsAtDouble: 0 });
    await call("PUT", "/match/local/m1/updateState", match);

    const restored = normaliseRestored(readMatch(await call("GET", "/match/restore/m1")));

    expect(restored).toEqual(match);
  });

  it("GET /user/me/matches and /user/me/matches/{matchId}: a match the UI played, as match-completion keeps it", async () => {
    await call("PUT", "/user/me");
    const botMatch = { ...config, legs: 1, player2Subject: "bot:3", player2Name: "Bot (Level 3)" };
    await call("POST", "/match/local/configure", configureRequest(profile, botMatch));
    let match = newMatch("m1", profile, botMatch);
    match = applyVisit(match, "player1", { kind: "score", score: 180, dartsAtDouble: 0 });
    match = applyVisit(match, "player2", { kind: "bust", dartsAtDouble: 0 });
    match = applyVisit(match, "player1", { kind: "score", score: 180, dartsAtDouble: 0 });
    match = applyVisit(match, "player2", { kind: "score", score: 45, dartsAtDouble: 0 });
    match = applyVisit(match, "player1", { kind: "checkout", score: 141, darts: 3, dartsAtDouble: 1 });
    await call("PUT", "/match/local/m1/updateState", { ...match, matchStatus: "COMPLETED" });

    // The message match-engine published, through match-completion's own schema and item.
    const message = JSON.parse(JSON.stringify(publisher.published[0]));
    await history.seed(toHistoryItem(CompletedMatchSchema.parse(message), "2026-12-10T18:30:00.000Z")!);

    const page = readMatchHistoryPage(await call("GET", "/user/me/matches"));
    expect(page.nextCursor).toBeNull();
    expect(page.matches).toEqual([
      expect.objectContaining({
        matchId: "m1",
        completedAt: "2026-12-10T18:30:00.000Z",
        initialStartingScore: 501,
        totalLegs: 1,
        won: true,
        opponentIsBot: true,
      }),
    ]);
    expect(page.matches[0].player).toMatchObject({ name: "Alice", legsWon: 1, totalMatchScore: 501, totalMatchDartsThrown: 9 });
    expect(page.matches[0].opponent).toMatchObject({ name: "Bot (Level 3)", legsWon: 0, totalMatchScore: 45 });

    const detail = readMatchHistoryDetail(await call("GET", "/user/me/matches/m1"));
    expect(detail).toEqual({ ...page.matches[0], legs: match.legs });
    expect(detail.legs).toEqual([
      {
        starter: "initiator",
        winner: "initiator",
        checkoutDarts: 3,
        initiator: [180, 180, 141],
        challenged: [0, 45],
        dartsAtDouble: { initiator: 1, challenged: 0 },
      },
    ]);
  });

  it("POST /practice/roundTheBoard, then GET /practice/roundTheBoard/history: a game the UI played, as kept", async () => {
    let game = newGame("3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c");
    for (let double = 1; double <= DOUBLES; double++) {
      for (let misses = 0; misses < double % 4; misses++) game = miss(game);
      game = hit(game);
    }

    await call("POST", "/practice/roundTheBoard", roundTheBoardRequest(game));

    const [message] = roundTheBoard.published;
    const item = toRoundTheBoardItem(RoundTheBoardMessageSchema.parse(message), "2026-12-11T12:00:00.000Z");
    expect(item).toMatchObject({
      idpSubject: "sub-alice",
      gameId: game.gameId,
      totalDarts: totalDarts(game),
      dartsPerDouble: game.completed,
    });

    // What match-completion stored, the game and the player's best (the item its update leaves for a new best),
    // listed by match-engine and read by the UI.
    await roundTheBoardHistory.seed(item);
    const best = updateBestInput("history", item.idpSubject, item.totalDarts);
    await roundTheBoardHistory.seed({ ...best.Key, bestTotalDarts: best.ExpressionAttributeValues![":darts"] });
    expect(readRoundTheBoardHistoryPage(await call("GET", "/practice/roundTheBoard/history"))).toEqual({
      games: [
        {
          gameId: game.gameId,
          completedAt: "2026-12-11T12:00:00.000Z",
          totalDarts: totalDarts(game),
          dartsPerDouble: game.completed,
        },
      ],
      nextCursor: null,
      bestTotalDarts: totalDarts(game),
    });
  });

  it("would catch a field the server stops sending", async () => {
    await call("PUT", "/user/me");
    const stats = (await call("GET", "/user/me/lifetimeStats")) as Record<string, unknown>;
    delete stats.gamesWon;

    expect(() => readLifetimeStats(stats)).toThrow();
  });
});
