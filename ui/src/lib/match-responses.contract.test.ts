import { beforeEach, describe, expect, it } from "vitest";
import { configureRequest, newMatch, profileUpdate } from "@/lib/match-requests";
import {
  readLifetimeStats,
  readMatch,
  readMatchHistoryDetail,
  readMatchHistoryPage,
  readProfile,
  readBobs27HistoryPage,
  readCricketHistoryPage,
  readFinish121HistoryPage,
  readRoundTheBoardHistoryPage,
} from "@/lib/match-responses";
import { TOURNAMENT_CODE } from "@/test/fake-match-engine";
import { normaliseRestored } from "@/lib/match-storage";
import * as bobs27 from "@/lib/bobs-27";
import * as cricket from "@/lib/cricket";
import * as finish121 from "@/lib/finish-121";
import { DOUBLES, hit, miss, newGame, roundTheBoardRequest, totalDarts } from "@/lib/round-the-board";
import { applyVisit } from "@/lib/visit";
import { MAX_ADMINISTRATORS, MAX_INVITATIONS } from "@/lib/administrators";
import { saveReturnTo, takeReturnTo } from "@/lib/return-to";
import { drawnPlayers, groupByVenue, invitationPath, lineOf, readInvitedTo, readNewInvitation, readOwnRegistrations, readPublicTournament, readTournament, readTournamentPage, readVenues, type Result, type Tournament } from "@/lib/tournament";
import {
  boardChoices,
  type Destination,
  matchStatus,
  readChampion,
  readPairing,
  resultLock,
  statsCoverage,
} from "@/lib/tournament-boards";
import { boardsNow, bullTies, groupMatches, groupOfRound, markerChoices, openingTab, removablePlayers } from "@/lib/tournament-groups";
import { drawWaits, notConfirmed, playerLimits, registerOffer } from "@/lib/tournament-players";
import type { CreateTournamentRequest, TournamentEdit } from "@/lib/tournament-requests";
import { type Phase, phaseOf, toStartsAt } from "@/lib/tournament-time";
import { boardNumber, boardOf, matchIndexOf, readBoardView, readToken, toBoard } from "@/lib/board-device";
import { currentLegOf } from "@/lib/board-visits";
import { exactVenue, normaliseKey } from "@/lib/venues";

/*
 * match-engine's and tournament-service's real responses, read with the UI's readers. They come from each service's own
 * handler, over its in-memory test repositories, driven by the UI's own request bodies: so a field the server renames
 * or stops sending fails here, as does one the UI starts expecting that the server never sends. This imports
 * code from match-engine, tournament-service, shared and match-completion-service, so run `npm ci` in those too (CI does).
 */

// handler.ts reads its configuration when it's loaded, so set it first; its real AWS clients are never called.
process.env.MATCH_COMPLETION_QUEUE_URL ??= "http://localhost:9324/000000000000/match-completion-queue.fifo";
process.env.ROUND_THE_BOARD_QUEUE_URL ??= "http://localhost:9324/000000000000/round-the-board-complete.fifo";
process.env.COGNITO_DOMAIN ??= "auth.example.test";
process.env.AWS_REGION ??= "eu-west-2";
process.env.POWERTOOLS_LOG_LEVEL ??= "SILENT";
const { AccountDeletionService } = await import("../../../match-engine/src/account-deletion");
const { createHandler } = await import("../../../match-engine/src/handler");
const { MatchService } = await import("../../../match-engine/src/match-service");
const { MatchHistoryService } = await import("../../../match-engine/src/match-history");
const { UserService } = await import("../../../match-engine/src/user-service");
const { RoundTheBoardService } = await import("../../../match-engine/src/round-the-board");
const { RoundTheBoardHistoryService } = await import("../../../match-engine/src/round-the-board-history");
const { Bobs27Service } = await import("../../../match-engine/src/bobs-27");
const { Bobs27HistoryService } = await import("../../../match-engine/src/bobs-27-history");
const { Finish121Service } = await import("../../../match-engine/src/finish-121");
const { Finish121HistoryService } = await import("../../../match-engine/src/finish-121-history");
const { CricketService } = await import("../../../match-engine/src/cricket");
const { CricketHistoryService } = await import("../../../match-engine/src/cricket-history");
const { EMPTY_LIFETIME_STATS } = await import("../../../match-engine/src/user-repository");
const { apiEvent } = await import("../../../match-engine/test/events");
const {
  FakeBobs27HistoryRepository,
  FakeCricketHistoryRepository,
  FakeFinish121HistoryRepository,
  FakeMatchHistoryRepository,
  FakeMatchRepository,
  FakePublisher,
  FakeRoundTheBoardHistoryRepository,
  FakeRoundTheBoardPublisher,
  FakeUserInfoClient,
  FakeUserRepository,
} = await import("../../../match-engine/test/fakes");
// tournament-service has the API's tournament and venue routes.
const { createHandler: createTournamentHandler } = await import("../../../tournament-service/src/handler");
const { TournamentService } = await import("../../../tournament-service/src/tournament");
const { AdministratorService } = await import("../../../tournament-service/src/administrator-service");
const { RegistrationService } = await import("../../../tournament-service/src/registration-service");
const { playerLimits: playerLimitsOnServer } = await import("../../../tournament-service/src/tournament-registrations");
const administratorLimits = await import("../../../tournament-service/src/tournament-administrators");
const { BoardService } = await import("../../../tournament-service/src/board-service");
const { TournamentStatsService } = await import("../../../tournament-service/src/tournament-stats");
const { LiveMatchService } = await import("../../../tournament-service/src/tournament-live");
const { afterLegs } = await import("../../../tournament-service/test/played-match");
const { hashCode } = await import("../../../shared/src/creation-codes");
const { normaliseKey: serverKey } = await import("../../../shared/src/names");
const { apiEvent: tournamentEvent } = await import("../../../tournament-service/test/events");
const { FakeBoardRepository, FakeCreatorNames, FakeTournamentRepository, storedCode } = await import("../../../tournament-service/test/fakes");
// What match-completion-service makes of the completed match match-engine publishes: the item it stores in the history.
const { MatchStateSchema: CompletedMatchSchema } = await import("../../../match-completion-service/src/match-state");
const { toHistoryItem } = await import("../../../match-completion-service/src/match-history");
// And what it makes of a finished practice game.
const { Bobs27MessageSchema, toBobs27Item, updateBestScoreInput } = await import(
  "../../../match-completion-service/src/bobs-27"
);
const { Finish121MessageSchema, readGame, toFinish121Item, updateBestCheckoutInput } = await import(
  "../../../match-completion-service/src/finish-121"
);
const { CricketMessageSchema, toCricketItem, mprHundredths, updateBestMprInput } = await import(
  "../../../match-completion-service/src/cricket"
);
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
let bobs27History: InstanceType<typeof FakeBobs27HistoryRepository>;
let finish121History: InstanceType<typeof FakeFinish121HistoryRepository>;
let cricketHistory: InstanceType<typeof FakeCricketHistoryRepository>;
let handler: ReturnType<typeof createHandler>;
let tournamentHandler: ReturnType<typeof createTournamentHandler>;

beforeEach(() => {
  users = new FakeUserRepository();
  publisher = new FakePublisher();
  history = new FakeMatchHistoryRepository();
  roundTheBoard = new FakeRoundTheBoardPublisher();
  roundTheBoardHistory = new FakeRoundTheBoardHistoryRepository();
  bobs27History = new FakeBobs27HistoryRepository();
  finish121History = new FakeFinish121HistoryRepository();
  cricketHistory = new FakeCricketHistoryRepository();
  handler = createHandler({
    matchService: new MatchService(new FakeMatchRepository(), publisher, () => "m1"),
    userService: new UserService(users, new FakeUserInfoClient({ email: "alice@example.com", name: "Alice" })),
    accountDeletionService: new AccountDeletionService([], users, { delete: async () => {} }),
    matchHistoryService: new MatchHistoryService(history),
    roundTheBoardService: new RoundTheBoardService(roundTheBoard),
    roundTheBoardHistoryService: new RoundTheBoardHistoryService(roundTheBoardHistory),
    bobs27Service: new Bobs27Service(roundTheBoard),
    bobs27HistoryService: new Bobs27HistoryService(bobs27History),
    finish121Service: new Finish121Service(roundTheBoard),
    finish121HistoryService: new Finish121HistoryService(finish121History),
    cricketService: new CricketService(roundTheBoard),
    cricketHistoryService: new CricketHistoryService(cricketHistory),
  });
  const tournaments = new FakeTournamentRepository();
  tournaments.codes.set(hashCode(TOURNAMENT_CODE, "tournament")!, storedCode());
  const boards = new FakeBoardRepository(tournaments);
  tournamentHandler = createTournamentHandler({
    // Keeps the names in the order given, so the draw is known.
    tournamentService: new TournamentService(tournaments, (max: number) => max - 1),
    administratorService: new AdministratorService(tournaments),
    registrationService: new RegistrationService(tournaments, async () => {}),
    boardService: new BoardService(tournaments, boards, async () => {}),
    statsService: new TournamentStatsService(tournaments, boards),
    liveService: new LiveMatchService(tournaments, boards),
    creatorNames: new FakeCreatorNames(),
  });
});

/** Calls the API as the signed-in player; returns the body of a successful response, parsed if it's JSON. */
async function call(method: string, url: string, body?: unknown, subject = profile.idpSubject): Promise<unknown> {
  const [path, query] = url.split("?") as [string, string?];
  const options = { subject, body, ...(query && { query: Object.fromEntries(new URLSearchParams(query)) }) };
  const response = /^\/(tournaments|tournament-codes|tournament-invitations|tournament-registrations|venues)/.test(path)
    ? await tournamentHandler(tournamentEvent(method, path, options))
    : await handler(apiEvent(method, path, options));
  expect(response.statusCode, `${method} ${url}`).toBeLessThan(300);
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
      tournamentEmails: true,
    });

    await call("PUT", "/user/me/profile", profileUpdate({ name: "Alice B", location: "GB" }));

    expect(readProfile(await call("GET", "/user/me"))).toMatchObject({ name: "Alice B", location: "GB" });
    await call("PUT", "/user/me/tournamentEmails", { isOn: false });
    expect(readProfile(await call("GET", "/user/me"))).toMatchObject({ name: "Alice B", tournamentEmails: false });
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

  it.each<[string, number[]]>([
    ["to the bullseye", Array.from({ length: bobs27.ROUNDS }, (_, i) => (i + 1) % 4)],
    ["to a bust", [0, 0, 1, 0, 0, 0]],
  ])("POST /practice/bobs27, then GET /practice/bobs27/history: a game the UI played %s, as kept, with the same score", async (_, hits) => {
    const game = hits.reduce(bobs27.enterRound, bobs27.newGame("7c1d9e2f-3a4b-4c5d-8e6f-0a1b2c3d4e5f"));
    expect(bobs27.isFinished(game)).toBe(true);

    await call("POST", "/practice/bobs27", bobs27.bobs27Request(game));

    const item = toBobs27Item(Bobs27MessageSchema.parse(roundTheBoard.published[0]), "2026-12-20T12:00:00.000Z");
    expect(item.idpSubject).toBe("sub-alice");
    await bobs27History.seed(item);
    const best = updateBestScoreInput("history", item.idpSubject, item.score);
    await bobs27History.seed({ ...best.Key, bestScore: best.ExpressionAttributeValues![":score"] });
    const score = bobs27.scoreOf(hits);
    expect(readBobs27HistoryPage(await call("GET", "/practice/bobs27/history"))).toEqual({
      games: [{ gameId: game.gameId, completedAt: "2026-12-20T12:00:00.000Z", score, hitsPerDouble: hits }],
      nextCursor: null,
      bestScore: score,
    });
  });

  it.each<[string, number[]]>([
    ["finished early", [0, 9, 3, 0, 6, 6, 9, 0, 6, 9, 0, 0]],
    ["to 170, by way of misses and new bases", [...Array(30).fill(9), 3, 0, 0, 0, 3, ...Array(18).fill(6), 3]],
    ["with no checkout", [0, 0]],
  ])("POST /practice/finish121, then GET /practice/finish121/history: a game the UI played %s, as kept, with the same best", async (_, attempts) => {
    const game = finish121.finish(attempts.reduce(finish121.enterAttempt, finish121.newGame("9e3f1a4b-5c6d-4e7f-8a9b-2c3d4e5f6a7b")));
    expect(finish121.isFinished(game)).toBe(true);
    expect(game.attempts).toEqual(attempts);

    await call("POST", "/practice/finish121", finish121.finish121Request(game));

    const message = Finish121MessageSchema.parse(roundTheBoard.published[0]);
    const item = toFinish121Item(message, "2026-12-20T12:00:00.000Z");
    expect(item.idpSubject).toBe("sub-alice");
    await finish121History.seed(item);
    const { highest } = readGame(message.attempts);
    if (highest !== null) {
      const { Key, ExpressionAttributeNames: names, ExpressionAttributeValues: values } = updateBestCheckoutInput("history", item.idpSubject, highest);
      await finish121History.seed({ ...Key, [names!["#checkout"]!]: values![":checkout"], [names!["#attempts"]!]: values![":attempts"] });
    }
    const expected = finish121.highestOf(attempts);
    expect(readFinish121HistoryPage(await call("GET", "/practice/finish121/history"))).toEqual({
      games: [
        {
          gameId: game.gameId,
          completedAt: "2026-12-20T12:00:00.000Z",
          highestCheckout: expected?.checkout ?? null,
          attemptsToHighest: expected?.attempts ?? null,
          attempts,
        },
      ],
      nextCursor: null,
      best: expected,
    });
  });

  it.each<[string, cricket.Thrower, string[][]]>([
    ["won 20–17", "player", [
      ["T20", "S20", "M"], ["S19", "S19", "M"], ["T19", "M", "S18"], ["S19", "T17", "M"], ["D18", "S17", "M"],
      ["S17", "T16", "M"], ["D17", "T16", "S16"], ["T15", "M", "M"], ["T15", "D25", "S25"],
    ]],
    ["lost, throwing second, with points on dead targets", "bot", [
      ["T20", "T19", "T18"], ["T20", "T20", "S19"], ["T17", "T16", "T15"], ["T19", "D18", "M"], ["M", "D25", "S25"],
    ]],
  ])("POST /practice/cricket, then GET /practice/cricket/history: a game the UI played, %s, as kept, with the same best", async (_, firstThrower, visits) => {
    let game = cricket.newGame("4b8e2f1c-7d3a-4e9b-a5c6-1f2e3d4c5b6a", 3, firstThrower);
    for (const visit of visits) {
      game = cricket.toThrow(game) === "bot" ? cricket.addBotVisit(game, visit) : visit.reduce(cricket.enterDart, game);
    }
    expect(game.visits).toEqual(visits);
    expect(cricket.isFinished(game)).toBe(true);

    await call("POST", "/practice/cricket", cricket.cricketRequest(game));

    const message = CricketMessageSchema.parse(roundTheBoard.published[0]);
    const item = toCricketItem(message, "2026-12-21T12:00:00.000Z");
    expect(item.idpSubject).toBe("sub-alice");
    await cricketHistory.seed(item);
    const { Key, ExpressionAttributeNames: names, ExpressionAttributeValues: values } = updateBestMprInput("history", item.idpSubject, mprHundredths(item));
    await cricketHistory.seed({ ...Key, [names!["#best"]!]: values![":best"] });

    const { player, bot } = cricket.standingOf(game);
    expect(readCricketHistoryPage(await call("GET", "/practice/cricket/history"))).toEqual({
      games: [
        {
          gameId: game.gameId,
          completedAt: "2026-12-21T12:00:00.000Z",
          botLevel: 3,
          firstThrower,
          won: cricket.winnerOf(game) === "player",
          darts: player.darts,
          marks: player.counted,
          points: player.points,
          botPoints: bot.points,
          visits,
        },
      ],
      nextCursor: null,
      best: cricket.mprHundredths(player),
    });
  });

  it("would catch a field the server stops sending", async () => {
    await call("PUT", "/user/me");
    const stats = (await call("GET", "/user/me/lifetimeStats")) as Record<string, unknown>;
    delete stats.gamesWon;

    expect(() => readLifetimeStats(stats)).toThrow();
  });
});

describe("tournament-service's responses, read by the UI", () => {
  const ID = "00000000-0000-4000-8000-000000000001";
  /** An hour from now or ago, as the wizard makes it from its date and time. */
  const startsAt = (hours = 1) => {
    const start = new Date(Date.now() + hours * 60 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    return toStartsAt({
      date: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
      time: `${pad(start.getHours())}:${pad(start.getMinutes())}`,
    })!;
  };
  const makeDraw = (expectedVersion = 1) => call("POST", `/tournaments/${ID}/draw`, { expectedVersion });
  const create = () =>
    call("POST", "/tournaments", {
      tournamentId: ID,
      name: "Friday Knockout",
      venueName: "The Rose & Crown",
      startsAt: startsAt(),
      format: { kind: "byRound", earlierRounds: 3, quarterFinal: 3, semiFinal: 5, final: 7 },
      players: ["Ann", "Bob", "Cat", "Dan", "Eve"],
      isRegistrationOpen: false,
      code: TOURNAMENT_CODE,
    } satisfies CreateTournamentRequest);

  it("a tournament with groups: its tables, matches and markers, then its knockout, and its boards' next matches", async () => {
    const players = ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"];
    const groupStage = { maxPlayers: 24, groupCount: 2, advancing: 2, bestOf: 1, startingScore: 501 };
    let undrawn = readTournament(await call("POST", "/tournaments", {
      tournamentId: ID,
      name: "Friday Groups",
      venueName: "The Crown",
      startsAt: startsAt(),
      format: { kind: "fixed", bestOf: 1 },
      players,
      groupStage,
      isPublic: true,
      isRegistrationOpen: false,
      code: TOURNAMENT_CODE,
    } satisfies CreateTournamentRequest));
    expect(undrawn).toMatchObject({ status: "upcoming", groupStage: { groupCount: 2, groups: [] } });
    // Everything about the groups can be changed until the draw.
    const { startsAt: start } = undrawn;
    const edit = { startsAt: start, format: { kind: "fixed", bestOf: 1 }, groupStage: { ...groupStage, maxPlayers: 12, startingScore: 301 } } satisfies TournamentEdit;
    const edited = readTournament(await call("PUT", `/tournaments/${ID}`, { ...edit, expectedVersion: undrawn.version }));
    expect(edited).toMatchObject({ groupStage: { maxPlayers: 12 }, scoring: { startingScore: 301 }, isPublic: true });
    undrawn = readTournament(await call("PUT", `/tournaments/${ID}`, { ...edit, groupStage, expectedVersion: edited.version }));
    const tokens: string[] = [];
    for (const board of [1, 2]) {
      const pairing = readPairing(await call("POST", `/tournaments/${ID}/boards/${board}/pairing`));
      const paired = await tournamentHandler(tournamentEvent("POST", "/boards/pair", { subject: null, token: null, body: { pairing } }));
      tokens.push(readToken(JSON.parse(paired.body!)));
    }
    let tournament = readTournament(await makeDraw(undrawn.version));
    expect(tournament).toMatchObject({ status: "inProgress", rounds: [] });
    expect(drawnPlayers(tournament).toSorted()).toEqual(players);
    expect(openingTab(tournament)).toBe("groups");
    const [first] = tournament.groupStage!.groups;
    expect(boardsNow(tournament)[0]!.next!.match).toMatchObject({ schedule: { state: "waiting", board: 1 }, marker: { kind: "player" } });
    expect(groupMatches(first!)).toMatchObject({ fixtures: Array(6).fill({ state: "ready" }), results: [] });

    const shown = await tournamentHandler(tournamentEvent("GET", "/board", { subject: null, token: null, authorization: `Board ${tokens[0]}` }));
    const view = readBoardView(JSON.parse(shown.body!));
    if (view.state !== "next") throw new Error(view.state);
    expect(view).toMatchObject({ marker: { kind: "player" }, upNext: { marker: { kind: "player" } } });
    expect(groupOfRound(view.match.round)).toBe(1);

    const [match] = tournament.groupStage!.groups[0]!.matches;
    const free = markerChoices(tournament, match!)[0]!.players[0]!;
    const marked = await call("PUT", `/tournaments/${ID}/matches/${match!.index}/marker`, { marker: free.seat, expectedVersion: tournament.version });
    tournament = readTournament(marked);
    expect(tournament.groupStage!.groups[0]!.matches[0]!.marker).toEqual({ kind: "player", ...free });

    const gone = removablePlayers(tournament, 2)[0]!;
    tournament = readTournament(await call("DELETE", `/tournaments/${ID}/players/${gone.seat}`, { expectedVersion: tournament.version }));
    expect(tournament.groupStage!.groups[1]!.removed).toEqual([{ seat: gone.seat, name: gone.name }]);

    // Three in a circle in what's left of Group 2.
    const circle = tournament.groupStage!.groups[1]!.matches.filter(({ state }) => state === "ready");
    const [a, b] = [circle[0]!.top, circle[0]!.bottom];
    const beats = (top: string, bottom: string) => (top === a && bottom === b) || (top === b && bottom !== a) || (top !== b && bottom === a);
    for (const { index, top, bottom } of circle) {
      const result = { walkover: beats(top!, bottom!) ? "top" : "bottom" };
      tournament = readTournament(await call("PUT", `/tournaments/${ID}/matches/${index}`, { result, expectedVersion: tournament.version }));
    }
    const [tie] = bullTies(tournament);
    expect(tie).toMatchObject({ group: 2, isDecided: false });
    const seats = tie!.players.map(({ seat }) => seat).toReversed();
    tournament = readTournament(await call("PUT", `/tournaments/${ID}/groups/2/bull`, { seats, expectedVersion: tournament.version }));
    expect(bullTies(tournament)[0]).toMatchObject({ isDecided: true, players: seats.map((seat) => ({ seat })) });

    // Without signing in, it's the same but for who runs it.
    const visit = (path = "") => tournamentHandler(tournamentEvent("GET", `/public/tournaments/${ID}${path}`, { subject: null, token: null }));
    const open = readPublicTournament(JSON.parse((await visit()).body!));
    const unsent = { venueKey: "", creatorName: "", isCreator: false, manage: null, format: expect.anything(), boards: undefined };
    expect({ ...open, boards: undefined }).toEqual({
      ...tournament,
      ...unsent,
      groupStage: { ...tournament.groupStage!, maxPlayers: undefined, groups: tournament.groupStage!.groups.map((group) => ({ ...group, bulls: [] })) },
    });
    const setVisibility = (isPublic: boolean) => call("PUT", `/tournaments/${ID}/visibility`, { isPublic, expectedVersion: tournament.version });
    tournament = readTournament(await setVisibility(false));
    expect(tournament.isPublic).toBe(false);
    expect((await visit()).statusCode).toBe(404);
    tournament = readTournament(await setVisibility(true));

    for (const group of tournament.groupStage!.groups.slice(0, 1)) {
      for (const { index } of group.matches) {
        const result = { walkover: "top" };
        tournament = readTournament(await call("PUT", `/tournaments/${ID}/matches/${index}`, { result, expectedVersion: tournament.version }));
      }
    }
    expect(tournament.groupStage!.groups.map(({ finished }) => finished.length)).toEqual([6, 3]);
    const name = tournament.groupStage!.groups[1]!.table[0]!.name;
    tournament = readTournament(await call("PUT", `/tournaments/${ID}/players/${lineOf(tournament, name)}`, { name: "Zed", expectedVersion: tournament.version }));
    expect(lineOf(tournament, "Zed")).not.toBeNull();
  });

  it("POST /tournament-codes/check: nothing to read, before the code is used", async () => {
    expect(await call("POST", "/tournament-codes/check", { code: TOURNAMENT_CODE })).toBeFalsy();
  });

  it("POST and PUT /tournaments, before the draw: the start, maximum and players, no rounds", async () => {
    const created = readTournament(await create());

    expect(created).toMatchObject({ tournamentId: ID, venueName: "The Rose & Crown", isCreator: true, status: "upcoming", rounds: [] });
    expect(created.players).toEqual(["Ann", "Bob", "Cat", "Dan", "Eve"]);
    expect(readTournament(await call("GET", `/tournaments/${ID}`))).toEqual(created);

    const edit: TournamentEdit = { startsAt: startsAt(48), maxPlayers: 16 };
    const edited = readTournament(await call("PUT", `/tournaments/${ID}`, { ...edit, expectedVersion: created.version }));
    expect(edited).toMatchObject({ startsAt: edit.startsAt, registration: { maxPlayers: 16, placesTaken: 5 }, playerCount: 5, version: 2 });
  });

  it("who's in it before the draw: added, registered, confirmed, moved back and removed", async () => {
    const path = `/tournaments/${ID}`;
    const startsWith = { tournamentId: ID, name: "Friday Knockout", venueName: "The Crown", startsAt: startsAt(), format: { kind: "fixed", bestOf: 3 } } as const;
    const empty = readTournament(await call("POST", "/tournaments", { ...startsWith, players: [], maxPlayers: 4, isRegistrationOpen: false, code: TOURNAMENT_CODE } satisfies CreateTournamentRequest));
    expect(empty).toMatchObject({ players: [], playerCount: 0, registration: { isOpen: false, maxPlayers: 4, lists: { registered: [], confirmed: [], reserves: [] } } });

    const added = readTournament(await call("POST", `${path}/players`, { names: ["Ann", "Bob"] }));
    expect(added.registration!.lists!.confirmed).toEqual([{ registrationId: null, name: "Ann" }, { registrationId: null, name: "Bob" }]);
    await call("PUT", `${path}/registration-settings`, { isOpen: true, maxPlayers: 4 });
    for (const name of ["Cat", "Dan", "Eve"]) await call("POST", `${path}/registration`, { name }, `sub-${name}`);
    const full = readTournament(await call("GET", path));
    const lists = full.registration!.lists!;
    expect([lists.registered, lists.reserves].map((list) => list.map(({ name }) => name))).toEqual([["Cat", "Dan"], ["Eve"]]);
    // Each player's own, and nobody else is sent the reserves.
    const own = async (who: string) => readTournament(await call("GET", path, undefined, who)).registration!;
    expect(await own("sub-Eve")).toMatchObject({ yours: { state: "reserve", name: "Eve", position: 1, of: 1 }, isReserveListFull: false });
    expect(registerOffer(await own("sub-Gus"))).toBe("reserve");
    expect(readOwnRegistrations(await call("GET", "/tournament-registrations", undefined, "sub-Cat"))).toEqual(new Map([[ID, expect.objectContaining({ state: "registered", name: "Cat" })]]));
    expect((await tournamentHandler(tournamentEvent("POST", `${path}/registration`, { subject: "sub-Gus", body: { name: "eve" } }))).statusCode).toBe(409);
    expect(readTournament(await call("GET", path, undefined, "sub-Cat")).registration).toMatchObject({ registered: ["Cat", "Dan"], lists: null });
    expect(drawWaits(full)).toEqual(["The draw needs at least 4 confirmed players. You have 2."]);

    const ids = lists.registered.map(({ registrationId }) => registrationId);
    const confirmed = readTournament(await call("POST", `${path}/registrations/confirm`, { registrationIds: ids }));
    expect(confirmed.players).toEqual(["Ann", "Bob", "Cat", "Dan"]);
    expect([notConfirmed(lists.registered, confirmed.registration!.lists!), drawWaits(confirmed)]).toEqual([[], []]);
    expect(readTournament(await call("POST", `${path}/registrations/${ids[0]}/unconfirm`)).registration!.registered).toEqual(["Cat"]);
    // The reserve gets the place of whoever is removed.
    expect(readTournament(await call("DELETE", `${path}/registrations/${ids[0]}`)).registration!.registered).toEqual(["Eve"]);
    expect(readTournament(await call("POST", `${path}/players/remove`, { name: "Ann" })).players).toEqual(["Bob", "Dan"]);
    expect(readTournament(await call("DELETE", `${path}/registration`, undefined, "sub-Eve")).registration).toMatchObject({ registered: [], yours: null });
  });

  it("the limits on a tournament's players are tournament-service's", () => {
    for (const groups of [false, true]) {
      const { min, max } = playerLimitsOnServer({ ...(groups && { groupStage: {} as never }) });
      expect(playerLimits(groups)).toEqual({ fewest: min, most: max });
    }
  });

  it("invites an administrator, who accepts, makes the draw and leaves", async () => {
    await create();
    const { code, tournament } = readNewInvitation(await call("POST", `/tournaments/${ID}/invitations`));
    expect(tournament.manage!.invitations).toHaveLength(1);
    // Kept while they sign in.
    const storage = { path: "", setItem: (_key: string, path: string) => (storage.path = path), getItem: () => storage.path, removeItem: () => {} };
    saveReturnTo(invitationPath(code), storage as unknown as Storage);
    expect(takeReturnTo(storage as unknown as Storage)).toBe(invitationPath(code));

    const as = (subject: string, method: string, path: string, body?: unknown) => call(method, path, body, subject);
    expect(readInvitedTo(await as("bob", "POST", "/tournament-invitations/check", { code }))).toEqual({ tournamentId: ID, name: "Friday Knockout", isAdministrator: false });
    const accepted = readTournament(await as("bob", "POST", "/tournament-invitations/accept", { code }));
    expect(accepted).toMatchObject({ isCreator: false, manage: { invitations: null } });
    const drawn = readTournament(await as("bob", "POST", `/tournaments/${ID}/draw`, { expectedVersion: accepted.version }));
    expect(drawn.status).toBe("inProgress");
    const { adminId } = accepted.manage!.administrators.find(({ isYou }) => isYou)!;
    expect(readTournament(await as("bob", "DELETE", `/tournaments/${ID}/administrators/${adminId}`)).manage).toBeNull();

    const again = readNewInvitation(await call("POST", `/tournaments/${ID}/invitations`));
    const { invitationId } = again.tournament.manage!.invitations![0]!;
    expect(readTournament(await call("DELETE", `/tournaments/${ID}/invitations/${invitationId}`)).manage!.invitations).toEqual([]);
    expect([MAX_ADMINISTRATORS, MAX_INVITATIONS]).toEqual([administratorLimits.MAX_ADMINISTRATORS, administratorLimits.MAX_INVITATIONS]);
  });

  it("POST .../draw: the draw, with byes and rounds", async () => {
    await create();
    const created = readTournament(await makeDraw());

    expect(created).toMatchObject({ isCreator: true, status: "inProgress", players: [] });
    expect(created.rounds.map((round) => [round.name, round.bestOf])).toEqual([
      ["Quarter-finals", 3],
      ["Semi-finals", 5],
      ["Final", 7],
    ]);
    expect(created.rounds[0]!.matches.map((match) => match.state)).toEqual(["bye", "ready", "bye", "bye"]);
    expect(readTournament(await call("GET", `/tournaments/${ID}`))).toEqual(created);
  });

  it("PUT .../matches and .../players: a score, a walkover, a rename, and the champion", async () => {
    await create();
    let tournament = readTournament(await makeDraw());
    const record = async (index: number, result: Result) =>
      readTournament(await call("PUT", `/tournaments/${ID}/matches/${index}`, { result, expectedVersion: tournament.version }));

    tournament = await record(1, { top: 2, bottom: 1 });
    tournament = await record(5, { walkover: "bottom" });
    tournament = await record(4, { top: 0, bottom: 3 });
    tournament = readTournament(
      await call("PUT", `/tournaments/${ID}/players/${lineOf(tournament, "Bob")}`, { name: "Rob", expectedVersion: tournament.version }),
    );
    tournament = await record(6, { top: 4, bottom: 1 });

    expect(tournament).toMatchObject({ status: "complete", champion: "Rob", version: 7 });
    expect(tournament.rounds[2]!.matches[0]).toEqual({
      index: 6,
      top: "Rob",
      bottom: "Eve",
      result: { top: 4, bottom: 1 },
      winner: "top",
      state: "played",
      // Not sent for a draw-only tournament: what the UI takes that to mean.
      schedule: null,
      corrected: false,
      hasStats: false,
    });
    expect(tournament.scoring).toBeNull();
  });

  /** A best of 3 for 4 players, as the wizard asks for it, with its draw made: Ann v Bob and Cat v Dan. */
  const createScored = async (boardCount: number) => {
    await call("POST", "/tournaments", {
      tournamentId: ID,
      name: "Friday Knockout",
      venueName: "The Crown",
      startsAt: startsAt(),
      format: { kind: "fixed", bestOf: 3 },
      players: ["Ann", "Bob", "Cat", "Dan"],
      isRegistrationOpen: false,
      code: TOURNAMENT_CODE,
      scoring: { startingScore: 501, boardCount },
    } satisfies CreateTournamentRequest);
    return readTournament(await makeDraw());
  };
  /** A request from a board's device, which isn't signed in. */
  const device = async (method: string, path: string, body?: unknown, authorization?: string) => {
    const options = { subject: null, token: null, body, ...(authorization && { authorization }) };
    const response = await tournamentHandler(tournamentEvent(method, path, options));
    expect(response.statusCode, path).toBeLessThan(300);
    return response.body === undefined ? undefined : JSON.parse(response.body);
  };
  const pair = async (board: number) => {
    const pairing = readPairing(await call("POST", `/tournaments/${ID}/boards/${board}/pairing`));
    return `Board ${(await device("POST", "/boards/pair", { pairing })).token}`;
  };
  const get = async () => readTournament(await call("GET", `/tournaments/${ID}`));
  const places = ({ rounds }: Tournament) => rounds[0]!.matches.map(matchStatus);

  it("a tournament with live viewing, for its viewers and boards", async () => {
    const response = await tournamentHandler(
      tournamentEvent("POST", "/tournaments", {
        subject: profile.idpSubject,
        body: {
          tournamentId: ID,
          name: "Friday Knockout",
          venueName: "The Crown",
          startsAt: startsAt(),
          format: { kind: "fixed", bestOf: 3 },
          players: ["Ann", "Bob", "Cat", "Dan"],
          isRegistrationOpen: false,
          code: TOURNAMENT_CODE,
          scoring: { startingScore: 501, boardCount: 1, liveViewing: true },
        } satisfies CreateTournamentRequest,
      }),
    );
    expect(response.statusCode).toBe(201);
    expect(readTournament(JSON.parse(response.body!)).scoring).toEqual({ startingScore: 501, boardCount: 1, liveViewing: true });
    const token = await pair(1);
    expect(readBoardView(await device("GET", "/board", undefined, token))).toMatchObject({ liveViewing: true, state: "notDrawn" });

    // The device sends each visit as the scorer has it; a viewer reads them back (tournament-live-viewing, D5, D8).
    await makeDraw();
    const started = readBoardView(await device("POST", "/board/matches/0/start", { firstThrower: "bottom" }, token));
    if (started.state !== "live") throw new Error("Not started");
    let match = applyVisit(started.matchState, "player2", { kind: "score", score: 60, dartsAtDouble: 0 });
    match = applyVisit(match, "player1", { kind: "bust", dartsAtDouble: 2 });
    const leg = currentLegOf(match)!;
    expect(leg).toEqual({
      attempt: Number(match.matchId.split(":")[2]),
      legs: { top: 0, bottom: 0 },
      starter: "bottom",
      visits: { top: [{ score: 0, dartsAtDouble: 2 }], bottom: [{ score: 60, dartsAtDouble: 0 }] },
    });
    await device("PUT", `/board/matches/${matchIndexOf(match.matchId)}/visits`, { ...leg, seq: 1 }, token);
    expect(await call("GET", `/tournaments/${ID}/matches/0/live`)).toMatchObject({
      state: "live",
      board: 1,
      seq: 1,
      currentLeg: { starter: leg.starter, visits: leg.visits },
    });

    // A device paired in its place carries on from the same visit, sending above what was kept (D18).
    const taken = readBoardView(await device("GET", "/board", undefined, await pair(1)));
    expect(taken).toMatchObject({ state: "live", seq: 1 });
    expect(taken.state === "live" && taken.matchState).toEqual(match);
  });

  it("a scored tournament: its boards, where each match is, and moving them", async () => {
    let tournament = await createScored(2);
    expect(tournament.scoring).toEqual({ startingScore: 501, boardCount: 2, liveViewing: false });
    expect(places(tournament)).toEqual(["Waiting · Board 1", "Waiting · Board 2"]);
    const move = async (index: number, to: Destination) =>
      (tournament = readTournament(
        await call("PUT", `/tournaments/${ID}/matches/${index}/schedule`, { to, expectedVersion: tournament.version }),
      ));

    // Everything the match sheet offers is accepted, and does what it says.
    expect(boardChoices(tournament, tournament.rounds[0]!.matches[0]!)).toEqual([
      { board: 2, waiting: tournament.rounds[0]!.matches[1] },
    ]);
    expect(places(await move(0, { board: 2 }))).toEqual(["Waiting · Board 2", "Waiting · Board 1"]);
    expect(places(await move(0, "hold"))).toEqual(["On hold", "Waiting · Board 1"]);
    expect(places(await move(0, "queue"))).toEqual(["Waiting · Board 2", "Waiting · Board 1"]);
    tournament = readTournament(await call("PUT", `/tournaments/${ID}/boards`, { boardCount: 3, expectedVersion: tournament.version }));
    expect(tournament.boards).toEqual([1, 2, 3].map((board) => ({ board, paired: false, pairedAt: null, lastSeenAt: null })));

    // A device pairs, starts its match and wins a leg.
    const token = await pair(1);
    const { matchState } = await device("POST", "/board/matches/1/start", { firstThrower: "top" }, token);
    await device("PUT", "/board/matches/1", afterLegs(matchState, "bottom"), token);
    tournament = await get();
    expect(tournament.boards![0]).toEqual({ board: 1, paired: true, pairedAt: expect.any(String), lastSeenAt: expect.any(String) });
    const live = tournament.rounds[0]!.matches[1]!;
    expect(live.schedule).toEqual({ state: "live", board: 1, legs: { top: 0, bottom: 1 } });
    expect(resultLock(tournament.rounds, live)).toBe("live");

    // Abandoned, and unpaired.
    expect(places(await move(1, "hold"))).toEqual(["Waiting · Board 2", "On hold"]);
    await call("DELETE", `/tournaments/${ID}/boards/1/pairing`);
    expect((await get()).boards![0]).toMatchObject({ paired: false, pairedAt: null });
  });

  it("a board's device: what it shows, and a match scored on it to the end", async () => {
    const show = async (token: string) => readBoardView(await device("GET", "/board", undefined, token));
    await call("POST", "/tournaments", {
      tournamentId: ID,
      name: "Friday Knockout",
      venueName: "The Crown",
      startsAt: startsAt(),
      format: { kind: "fixed", bestOf: 3 },
      players: ["Ann", "Bob", "Cat", "Dan"],
      isRegistrationOpen: false,
      code: TOURNAMENT_CODE,
      scoring: { startingScore: 501, boardCount: 2 },
    } satisfies CreateTournamentRequest);
    const pairing = readPairing(await call("POST", `/tournaments/${ID}/boards/1/pairing`));
    const boardToken = readToken(await device("POST", "/boards/pair", { pairing }));
    expect([boardOf(boardToken), boardNumber(boardToken)]).toEqual([`${ID}.1`, "1"]);
    const token = `Board ${boardToken}`;
    expect(await show(token)).toEqual({ tournamentName: "Friday Knockout", board: 1, liveViewing: false, state: "notDrawn" });
    await makeDraw();
    expect(await show(token)).toEqual({
      tournamentName: "Friday Knockout",
      board: 1,
      liveViewing: false,
      state: "next",
      match: { matchIndex: 0, top: "Ann", bottom: "Bob", round: "Semi-finals", bestOf: 3, startingScore: 501 },
    });

    // Scored by the app's own rules, from the match the server starts. Bob throws first and Ann wins the first leg.
    const started = readBoardView(await device("POST", "/board/matches/0/start", { firstThrower: "bottom" }, token));
    if (started.state !== "live") throw new Error("Not started");
    let match = started.matchState;
    expect(match.currentTurnPlayerSubject).toBe("user2_subject");
    const turn = () => (match.currentTurnPlayerSubject === "user1_subject" ? "player1" : "player2");
    const winLeg = (winner: "player1" | "player2") => {
      const scores = [180, 180, 141];
      while (scores.length > 0) {
        const player = turn();
        if (player !== winner) match = applyVisit(match, player, { kind: "score", score: 60, dartsAtDouble: 0 });
        else {
          const score = scores.shift()!;
          match = applyVisit(match, player, scores.length > 0 ? { kind: "score", score, dartsAtDouble: 0 } : { kind: "checkout", score, darts: 3, dartsAtDouble: 1 });
        }
      }
    };
    const save = () => device("PUT", `/board/matches/${matchIndexOf(match.matchId)}`, toBoard(match), token);
    winLeg("player1");
    await save();
    // Another device would carry on from here: the next leg, with Ann to start it.
    const resumed = await show(token);
    if (resumed.state !== "live") throw new Error("Not live");
    expect(resumed.matchState).toEqual(normaliseRestored(match));
    expect(resumed.matchState.currentLegStarterPlayerSubject).toBe("user1_subject");

    match = resumed.matchState;
    winLeg("player1");
    match = { ...match, matchStatus: "COMPLETED" };
    await save();
    await save();
    expect((await get()).rounds[0]!.matches[0]).toMatchObject({ result: { top: 2, bottom: 0 }, winner: "top" });

    // The other match is on Board 2, and the final isn't ready. On a closed board, nothing.
    expect(await show(token)).toEqual({ tournamentName: "Friday Knockout", board: 1, liveViewing: false, state: "waiting" });
    for (const index of [1, 2]) {
      await call("PUT", `/tournaments/${ID}/matches/${index}`, { result: { walkover: "top" }, expectedVersion: (await get()).version });
    }
    expect((await show(token)).state).toBe("allComplete");
  });

  it("GET .../champion: the winner's matches, and their scoring where a board recorded it", async () => {
    await createScored(1);
    const token = await pair(1);
    const { matchState } = await device("POST", "/board/matches/0/start", { firstThrower: "top" }, token);
    await device("PUT", "/board/matches/0", afterLegs(matchState, "top", "bottom", "top"), token);
    for (const [index, result] of [[1, { walkover: "top" }], [2, { top: 2, bottom: 0 }]] as const) {
      await call("PUT", `/tournaments/${ID}/matches/${index}`, { result, expectedVersion: (await get()).version });
    }

    const champion = readChampion(await call("GET", `/tournaments/${ID}/champion`));
    expect(champion).toMatchObject({ name: "Ann", legsWon: 4, legsLost: 1, stats: { matchesCounted: 1 } });
    expect(champion.run.map(({ opponent, hasStats }) => [opponent, hasStats])).toEqual([["Bob", true], ["Cat", false]]);
    expect(statsCoverage(champion)).toBe("From 1 of 2 matches");
  });

  it("GET .../matches/{index}/stats: a match a board scored, read as a Play mode match is", async () => {
    await createScored(1);
    const token = await pair(1);
    const { matchState } = await device("POST", "/board/matches/0/start", { firstThrower: "top" }, token);
    await device("PUT", "/board/matches/0", afterLegs(matchState, "top", "bottom", "top"), token);

    // The bracket still reads, with the fields a scored tournament adds to it.
    expect(readTournament(await call("GET", `/tournaments/${ID}`)).rounds[0]!.matches[0]).toMatchObject({
      result: { top: 2, bottom: 1 },
      hasStats: true,
      corrected: false,
    });
    const detail = readMatchHistoryDetail(await call("GET", `/tournaments/${ID}/matches/0/stats`));
    expect(detail).toMatchObject({ won: true, player: { name: "Ann", legsWon: 2 }, opponent: { name: "Bob", legsWon: 1 } });
    expect(detail.legs).toHaveLength(3);

    // Corrected by hand: the stats go, and the bracket says so.
    const { version } = await get();
    await call("PUT", `/tournaments/${ID}/matches/0`, { result: { top: 2, bottom: 0 }, expectedVersion: version });
    expect((await get()).rounds[0]!.matches[0]).toMatchObject({ hasStats: false, corrected: true });
  });

  it("GET /tournaments and GET /venues/{key}/tournaments: summaries, grouped by venue", async () => {
    await create();

    const tab = async (name: Phase) => readTournamentPage(await call("GET", `/tournaments?tab=${name}`)).tournaments;
    const page = { tournaments: await tab("upcoming") };
    // The UI calls it what the server lists it under, drawn or not.
    expect(page.tournaments.map((found) => phaseOf(found, new Date()))).toEqual(["upcoming"]);
    const early = readTournament(await makeDraw());
    expect(phaseOf(early, new Date())).toBe("upcoming");
    expect(await tab("upcoming")).toHaveLength(1);
    expect([await tab("live"), await tab("results")]).toEqual([[], []]);
    expect(page.tournaments).toEqual([expect.objectContaining({ tournamentId: ID, venueKey: "the-rose-and-crown", champion: null })]);
    expect(groupByVenue(page.tournaments).map((group) => group.venueName)).toEqual(["The Rose & Crown"]);
    expect(readTournamentPage(await call("GET", "/venues/the-rose-and-crown/tournaments")).tournaments).toHaveLength(1);
  });

  it("GET /venues: every venue, keyed exactly as the UI keys what is typed", async () => {
    await create();

    const venues = readVenues(await call("GET", "/venues"));
    expect(venues).toEqual([expect.objectContaining({ venueKey: "the-rose-and-crown", displayName: "The Rose & Crown", tournamentCount: 1 })]);
    expect(exactVenue(venues, "the rose and crown")).toBe(venues[0]);
  });

  it.each(["The Rose & Crown", "  O'Neill's   Bar ", "Café 22", "Ｔｈｅ Ｃｒｏｗｎ", "Rose&Crown", "!!!"])(
    "normalises %j as tournament-service does",
    (name) => {
      expect(normaliseKey(name)).toBe(serverKey(name));
    },
  );
});
