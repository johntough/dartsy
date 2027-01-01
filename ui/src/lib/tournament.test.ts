import { describe, expect, it } from "vitest";
import {
  administratorsPath,
  formatLines,
  playersPath,
  playersText,
  groupByVenue,
  invitationPath,
  isValidScore,
  legsToWin,
  lineOf,
  MAX_BOARDS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  readInvitedTo,
  readNewInvitation,
  readOwnRegistrations,
  readPublicTournament,
  readTournament,
  readTournamentPage,
  readVenues,
  scoreText,
  scoringText,
  STARTING_SCORES,
  statsPath,
  TOURNAMENT_NAME_MAX_LENGTH,
  tournamentPath,
  watchPath,
  type TournamentSummary,
  winnerPath,
} from "@/lib/tournament";
import { groupsTournament, publicAnswer } from "@/test/fake-groups";
import { fakeTournament, undrawnTournament, view } from "@/test/fake-tournaments";

const tournament = (change: Parameters<typeof fakeTournament>[0] = {}) => view(fakeTournament(change), "sub-bob");

const summary = (n: number, venueKey: string, venueName = venueKey): TournamentSummary => ({
  tournamentId: `t${n}`,
  name: `Cup ${n}`,
  venueKey,
  venueName,
  creatorName: "Bob",
  startsAt: `2026-12-0${n}T19:00:00.000Z`,
  playerCount: 8,
  status: "inProgress",
  champion: null,
});

describe("limits", () => {
  it("match match-engine's", () => {
    expect([MIN_PLAYERS, MAX_PLAYERS, TOURNAMENT_NAME_MAX_LENGTH]).toEqual([4, 512, 40]);
    expect([MAX_BOARDS, STARTING_SCORES]).toEqual([8, [301, 501, 801, 1001]]);
  });
});

describe("scoringText", () => {
  it("says the starting score and the boards", () => {
    expect(scoringText({ startingScore: 501, boardCount: 4 })).toBe("501, scored on 4 boards");
    expect(scoringText({ startingScore: 301, boardCount: 1 })).toBe("301, scored on 1 board");
  });
});

describe("readOwnRegistrations", () => {
  it("reads each by its tournament", () => {
    const reserve = { tournamentId: "a", state: "reserve", name: "Ann", position: 1, of: 2 };
    const confirmed = { tournamentId: "b", state: "confirmed", name: "Ann B" };
    expect(readOwnRegistrations({ registrations: [reserve, confirmed] })).toEqual(new Map([["a", reserve], ["b", confirmed]]));
    expect(() => readOwnRegistrations({ registrations: [{ ...reserve, position: undefined }] })).toThrow();
  });
});

describe("readTournament", () => {
  it("reads a tournament with its bracket", () => {
    const sent = tournament({ results: [{ top: 2, bottom: 0 }, { walkover: "top" }, null] });

    expect(readTournament(JSON.parse(JSON.stringify(sent)))).toEqual(sent);
  });

  it("reads a by-round format and a finished tournament", () => {
    const format = { kind: "byRound", earlierRounds: 3, quarterFinal: 5, semiFinal: 7, final: 9 } as const;
    const finished = tournament({ format, results: [{ top: 2, bottom: 0 }, { top: 0, bottom: 2 }, { top: 2, bottom: 1 }] });

    expect(readTournament(finished)).toMatchObject({ format, status: "complete", champion: "Ann" });
  });

  it("reads a tournament scored on boards: where each match is, and its boards for its creator only", () => {
    const stored = fakeTournament({
      scoring: { startingScore: 501, boardCount: 2 },
      schedule: { 0: { state: "live", board: 1, legs: { top: 1, bottom: 0 } }, 1: { state: "held" } },
    });

    const mine = readTournament(JSON.parse(JSON.stringify(view(stored, "sub-bob"))));
    expect(mine).toEqual(view(stored, "sub-bob"));
    expect(mine.rounds[0]!.matches.map(({ schedule }) => schedule?.state)).toEqual(["live", "held"]);
    expect(mine.boards).toHaveLength(2);
    expect(readTournament(view(stored, "sub-alice")).boards).toBeUndefined();
  });

  it("reads who runs it, for those who do (group-tournaments, D57)", () => {
    const invitation = { invitationId: "i1", createdAt: "2026-12-01T19:00:00.000Z", expiresAt: "2026-12-08T19:00:00.000Z" };
    const stored = fakeTournament({ others: [{ adminId: "a1", subject: "sub-cat", name: "Cat" }], invitations: [{ ...invitation, code: "c" }] });

    const mine = readTournament(view(stored, "sub-bob"));
    expect(mine.manage).toEqual({
      administrators: [
        { adminId: "creator", name: "Bob", isCreator: true, isYou: true },
        { adminId: "a1", name: "Cat", isCreator: false, isYou: false },
      ],
      invitations: [invitation],
    });
    expect(readTournament(view(stored, "sub-cat")).manage!.invitations).toBeNull();
    expect(readTournament(view(stored, "sub-alice")).manage).toBeNull();
    expect(readNewInvitation({ code: "abc", tournament: mine })).toEqual({ code: "abc", tournament: mine });
    expect(() => readNewInvitation({ tournament: mine })).toThrow();
    const invitedTo = { tournamentId: "t1", name: "Friday Knockout", isAdministrator: false };
    expect(readInvitedTo(invitedTo)).toEqual(invitedTo);
    expect(() => readInvitedTo({ ...invitedTo, name: undefined })).toThrow();
  });

  it("reads a draw-only tournament's matches, which say nothing about boards", () => {
    const sent = tournament();
    const rounds = sent.rounds.map((round) => ({
      ...round,
      matches: round.matches.map(({ index, top, bottom, result, winner, state }) => ({ index, top, bottom, result, winner, state })),
    }));

    expect(readTournament({ ...sent, rounds })).toEqual(sent);
    expect(sent.rounds[0]!.matches[0]).toMatchObject({ schedule: null, corrected: false, hasStats: false });
  });

  it("reads one that isn't drawn: its players, and no rounds", () => {
    const undrawn = view(undrawnTournament(), "sub-bob");

    expect(readTournament(undrawn)).toEqual(undrawn);
    expect(undrawn).toMatchObject({ status: "upcoming", players: ["Dan", "Ann", "Cat", "Bob"], rounds: [] });
    expect(() => readTournament({ ...undrawn, rounds: tournament().rounds })).toThrow();
  });

  it.each([
    ["no rounds, though it's drawn", { rounds: [] }],
    ["no players list", { players: undefined }],
    ["nothing about who's registered", { registration: undefined }],
    ["no start", { startsAt: undefined }],
    ["an unknown status", { status: "paused" }],
    ["an unknown format", { format: { kind: "league", bestOf: 3 } }],
    ["no version", { version: undefined }],
    ["an empty ID", { tournamentId: "" }],
    ["an unknown match state", { rounds: [{ name: "Final", bestOf: 3, matches: [{ index: 0, top: "A", bottom: "B", result: null, winner: null, state: "abandoned" }] }] }],
    ["a result that is neither a score nor a walkover", { rounds: [{ name: "Final", bestOf: 3, matches: [{ index: 0, top: "A", bottom: "B", result: { walkover: "left" }, winner: "top", state: "played" }] }] }],
  ])("throws for %s", (_, change) => {
    expect(() => readTournament({ ...tournament(), ...change })).toThrow();
  });
});

describe("readTournament, with groups", () => {
  it("has nobody separated by averages if the service doesn't say", () => {
    const { groupStage, ...rest } = view(groupsTournament(), "");
    const groups = groupStage!.groups.map((group) => ({ ...group, byAverage: undefined }));
    expect(readTournament({ ...rest, groupStage: { ...groupStage!, groups } }).groupStage!.groups.map(({ byAverage }) => byAverage)).toEqual([[], []]);
  });
});

describe("readPublicTournament", () => {
  it("fills in what someone who isn't signed in isn't sent", () => {
    const cup = groupsTournament({ creatorSubject: "sub-bob" });
    const read = readPublicTournament(publicAnswer(cup, []));

    expect(read).toMatchObject({ name: "Friday Groups", isCreator: false, manage: null, creatorName: "", venueKey: "", players: [], isPublic: true });
    expect(read.groupStage!.groups.map(({ bulls }) => bulls)).toEqual([[], []]);
    expect(read.groupStage!.groups[0]!.table).toEqual(readTournament(view(cup, "")).groupStage!.groups[0]!.table);
  });

  it("throws if it isn't one", () => {
    expect(() => readPublicTournament(null)).toThrow();
    expect(() => readPublicTournament({ message: "Not Found" })).toThrow();
  });
});

describe("readTournamentPage and readVenues", () => {
  it("read a page of summaries", () => {
    const page = { tournaments: [summary(1, "the-crown"), { ...summary(2, "x"), status: "complete", champion: "Ann" }], nextCursor: "c" };

    expect(readTournamentPage(page)).toEqual(page);
    expect(readTournamentPage({ tournaments: [], nextCursor: null })).toEqual({ tournaments: [], nextCursor: null });
  });

  it("throw for a page without its cursor, or a summary without a venue", () => {
    expect(() => readTournamentPage({ tournaments: [] })).toThrow();
    expect(() => readTournamentPage({ tournaments: [{ ...summary(1, "x"), venueKey: undefined }], nextCursor: null })).toThrow();
    expect(() => readTournamentPage({ tournaments: [{ ...summary(1, "x"), tournamentId: "" }], nextCursor: null })).toThrow();
  });

  it("read the venues, and throw for a venue without a key", () => {
    const venue = { venueKey: "the-crown", displayName: "The Crown", tournamentCount: 2, lastTournamentAt: "2026-12-01T19:00:00.000Z" };

    expect(readVenues({ venues: [venue] })).toEqual([venue]);
    expect(() => readVenues({ venues: [{ ...venue, venueKey: "" }] })).toThrow();
    expect(() => readVenues([venue])).toThrow();
  });
});

describe("formatLines", () => {
  const byRound = { kind: "byRound", earlierRounds: 3, quarterFinal: 5, semiFinal: 7, final: 9 } as const;

  it("is one best of when it's the same throughout", () => {
    expect(formatLines({ kind: "fixed", bestOf: 5 }, 64)).toEqual(["Best of 5"]);
  });

  it("has only the stages that many players will play", () => {
    const last = ["Semi-finals: best of 7", "Final: best of 9"];
    expect(formatLines(byRound, 4)).toEqual(last);
    expect(formatLines(byRound, 5)).toEqual(["Quarter-finals: best of 5", ...last]);
    expect(formatLines(byRound, 8)).toEqual(["Quarter-finals: best of 5", ...last]);
    expect(formatLines(byRound, 9)).toEqual(["Earlier rounds: best of 3", "Quarter-finals: best of 5", ...last]);
  });
});

describe("scores", () => {
  it("need half the legs, rounded up, to win", () => {
    expect([1, 3, 7, 31].map(legsToWin)).toEqual([1, 2, 4, 16]);
  });

  it.each([
    [4, 0, 7, true],
    [4, 3, 7, true],
    [3, 4, 7, true],
    [4, 4, 7, false],
    [5, 0, 7, false],
    [3, 2, 7, false],
    [0, 0, 1, false],
    [0, 1, 1, true],
  ])("%i-%i in a best of %i is possible: %s", (top, bottom, bestOf, valid) => {
    expect(isValidScore(top, bottom, bestOf)).toBe(valid);
  });

  it("show legs, or W/O for the walkover winner and a dash for the other player", () => {
    expect(scoreText({ top: 3, bottom: 1 }, "top")).toBe("3");
    expect(scoreText({ top: 3, bottom: 1 }, "bottom")).toBe("1");
    expect(scoreText({ walkover: "bottom" }, "bottom")).toBe("W/O");
    expect(scoreText({ walkover: "bottom" }, "top")).toBe("–");
  });
});

describe("tournamentPath", () => {
  it("is the tournament page with the ID", () => {
    expect(tournamentPath("00000000-0000-4000-8000-000000000001")).toBe("/tournament?id=00000000-0000-4000-8000-000000000001");
    expect(tournamentPath("a b&c")).toBe("/tournament?id=a%20b%26c");
  });
});

describe("statsPath", () => {
  it("adds to the page the match was selected on", () => {
    expect(statsPath(winnerPath("a"), 5)).toBe("/tournament?id=a&view=winner&stats=5");
  });
});

describe("winnerPath", () => {
  it("is the winner's page of the tournament", () => {
    expect(winnerPath("a b&c")).toBe("/tournament?id=a%20b%26c&view=winner");
  });
});

it("counts players in words, and has a page for them", () => {
  expect([0, 1, 2].map(playersText)).toEqual(["0 players", "1 player", "2 players"]);
  expect(playersPath("a b&c")).toBe("/tournament/players?id=a%20b%26c");
});

describe("administratorsPath and invitationPath", () => {
  it("are who runs a tournament, and an invitation's link", () => {
    expect(administratorsPath("a b&c")).toBe("/tournament/administrators?id=a%20b%26c");
    expect(invitationPath("abc")).toBe("/tournaments/join#abc");
  });
});

describe("watchPath", () => {
  it("is the watch screen for the tournament's match (tournament-live-viewing, D13)", () => {
    expect(watchPath("00000000-0000-4000-8000-000000000001", 6)).toBe("/tournament/watch?id=00000000-0000-4000-8000-000000000001&match=6");
    expect(watchPath("a b&c", 0)).toBe("/tournament/watch?id=a%20b%26c&match=0");
  });
});

describe("lineOf", () => {
  it("finds a player's line in the draw, top or bottom of their first match", () => {
    const drawn = tournament({ players: ["Ann", "Bob", "Cat", "Dan", "Eve"] });

    expect(["Ann", "Bob", "Cat", "Dan", "Eve"].map((name) => lineOf(drawn, name))).toEqual([0, 2, 3, 4, 6]);
    expect(lineOf(drawn, "Zed")).toBeNull();
    const full = tournament({ players: ["A", "B", "C", "D", "E", "F", "G", "H"] });
    expect(full.rounds[0]!.matches[2]!.bottom).toBe("F");
    expect(lineOf(full, "F")).toBe(5);
  });
});

describe("groupByVenue", () => {
  it("groups by venue in order of each venue's first tournament, keeping the list's order within each", () => {
    const groups = groupByVenue([
      summary(5, "plough", "The Plough"),
      summary(4, "crown", "The Crown"),
      summary(3, "plough", "The Plough"),
      summary(2, "arrows", "Arrows"),
      summary(1, "crown", "The Crown"),
    ]);

    expect(groups.map((group) => [group.venueKey, group.venueName, group.tournaments.map((t) => t.tournamentId)])).toEqual([
      ["plough", "The Plough", ["t5", "t3"]],
      ["crown", "The Crown", ["t4", "t1"]],
      ["arrows", "Arrows", ["t2"]],
    ]);
  });

  it("has no groups for no tournaments", () => {
    expect(groupByVenue([])).toEqual([]);
  });
});
