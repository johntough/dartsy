import { newMatch } from "@/lib/match-requests";
import type { Result, Side } from "@/lib/tournament";
import type { Destination } from "@/lib/tournament-boards";
import type { CreateTournamentRequest, TournamentEdit } from "@/lib/tournament-requests";
import { chooseInGroupStage, drawGroupStage, publicAnswer, recordInGroupStage, removeFromGroupStage, setUndrawnGroups, renameSeat } from "@/test/fake-groups";
import { normaliseKey } from "@/lib/venues";
import { answerLeagues, type FakeLeague } from "@/test/fake-leagues";
import {
  type FakeCurrentLeg,
  type FakeTournament,
  boardView,
  drawInOrder,
  fillBoards,
  inTab,
  latestFirst,
  liveView,
  moveInSchedule,
  saveOnBoard,
  saveVisits,
  startOnBoard,
  summary,
  venuesOf,
  view,
  runs,
  tournamentInvitationCode,
} from "@/test/fake-tournaments";
import { changeOwn, changePlayers, registrationOf, settlePlayers } from "@/test/fake-registrations";
import { scoreOf } from "@/lib/bobs-27";
import { replay, type Thrower } from "@/lib/cricket";
import { highestOf } from "@/lib/finish-121";
import type {
  Bobs27HistoryEntry,
  CricketHistoryEntry,
  Finish121HistoryEntry,
  LifetimeStats,
  MatchConfigRequest,
  MatchData,
  MatchHistoryDetail,
  PlayerProfile,
  RoundTheBoardHistoryEntry,
} from "@/lib/types";

/*
 * A fake match-engine, answering the UI's requests from memory: for the hook and component tests (through
 * src/test/fakes.ts) and the Playwright tests (e2e/, through page.route). Imports nothing test-runner specific, so both
 * can load it. The contract tests (src/lib/*.contract.test.ts) check the real API's shapes; this only has to answer the
 * way it does, and fail when a test asks it to.
 */

export const MATCH_ENGINE_URL = "https://match-engine.test";

export const ALICE: PlayerProfile = { idpSubject: "sub-alice", name: "Alice", email: "alice@example.com", location: "GB", tournamentEmails: true };

type Request = { method: string; path: string; body: unknown; authorization?: string };
type Fault = { method: string; path: RegExp; result: number | "network" | Promise<void> };

const json = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A code that creates a tournament. */
export const TOURNAMENT_CODE = "T-7K4M-Q2XP-9RWD";
/** A code that creates a league, or a later season of one. */
export const LEAGUE_CODE = "L-3H8N-V5ZT-6JBC";

export class FakeMatchEngine {
  user: PlayerProfile = { ...ALICE };
  /** Whether GET /user/me finds the user (a first sign-in isn't registered until PUT /user/me). */
  registered = true;
  /** How many requests deleting the account takes: each before the last answers 202. */
  accountDeletionsLeft = 1;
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
    dartsAtDouble: 0,
    doublesHit: 0,
  };
  nextMatchId = "m1";
  /** The signed-in player's completed matches, newest first, as GET /user/me/matches pages them. */
  history: MatchHistoryDetail[] = [];
  /** Matches in a page of the history; the real one has 20. */
  historyPageSize = 20;
  /** The finished Round the Board games sent to POST /practice/roundTheBoard, in order. */
  roundTheBoardGames: { gameId: string; dartsPerDouble: number[] }[] = [];
  /** The player's finished Round the Board games, newest first, as GET /practice/roundTheBoard/history pages them. */
  roundTheBoardHistory: RoundTheBoardHistoryEntry[] = [];
  /** The finished Bob's 27 games sent to POST /practice/bobs27, in order, and the player's history of them, newest first. */
  bobs27Games: { gameId: string; hitsPerDouble: number[] }[] = [];
  bobs27History: Bobs27HistoryEntry[] = [];
  /** And the same for 121 Finish. */
  finish121Games: { gameId: string; attempts: number[] }[] = [];
  finish121History: Finish121HistoryEntry[] = [];
  /** And for Cricket. */
  cricketGames: { gameId: string; botLevel: number; firstThrower: Thrower; visits: string[][] }[] = [];
  cricketHistory: CricketHistoryEntry[] = [];
  /** Every tournament, by anyone: GET /tournaments?tab= lists them by startsAt, and whether they're drawn and finished. */
  tournaments: FakeTournament[] = [];
  /** The codes that can still be used to create a tournament, as the browser sends them. */
  tournamentCodes = [TOURNAMENT_CODE];
  /** The same, for a league or season. */
  leagueCodes = [LEAGUE_CODE];
  /** Tournaments in a page of a list; the real one has 30. */
  tournamentPageSize = 30;
  /** Every league, by anyone. */
  leagues: FakeLeague[] = [];
  /** How many codes to pair a board have been made, and those not used yet. */
  pairings = 0;
  codes: string[] = [];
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
    const authorization = new Headers(init.headers).get("authorization") ?? undefined;
    this.requests.push({ method, path, body, ...(authorization && { authorization }) });

    const fault = this.faults.findIndex((f) => f.method === method && f.path.test(path));
    if (fault !== -1) {
      const [{ result }] = this.faults.splice(fault, 1);
      if (result === "network") throw new TypeError("Failed to fetch");
      if (typeof result === "number") return json({ message: "fault" }, result);
      await result;
    }
    return /^\/boards?(\/|$)/.test(path) ? this.answerDevice(method, path, body, authorization) : this.answer(method, path, body);
  }

  private answer(method: string, path: string, body: unknown): Response {
    if (/^\/(tournament|league)-codes\/check$/.test(path)) {
      const { code } = body as { code: string };
      const codes = path.startsWith("/league") ? this.leagueCodes : this.tournamentCodes;
      return codes.includes(code) ? new Response(null, { status: 204 }) : json({ message: "Not Found" }, 404);
    }
    if (method === "POST" && /^\/(tournaments|leagues)\/forgetMe$/.test(path)) return new Response(null, { status: 204 });
    const invited = path.match(/^\/tournament-invitations\/(check|accept)$/);
    if (invited) return this.answerInvitation(invited[1]!, (body as { code: string }).code);
    if (method === "GET" && path === "/tournament-registrations") {
      const registrations = this.tournaments.flatMap((tournament) => {
        const own = registrationOf(tournament, this.user.idpSubject)?.yours;
        return own ? [{ tournamentId: tournament.tournamentId, ...own }] : [];
      });
      return json({ registrations });
    }
    if (/^\/(tournaments|venues)(\/|\?|$)/.test(path)) return this.answerTournaments(method, path, body);
    if (path.startsWith("/public/tournaments/")) {
      const [id, ...segments] = path.split("/").slice(3);
      const answered = publicAnswer(this.tournaments.find(({ tournamentId }) => tournamentId === id), segments);
      return answered === undefined ? json({ message: "Not Found" }, 404) : json(answered);
    }
    if (/^\/(leagues|league-addresses|league-invitations|public)[/?]/.test(`${path}/`)) {
      const { status, body: answered } = answerLeagues(this.leagues, this.leagueCodes, this.user.idpSubject, method, path, body);
      return json(answered, status);
    }
    const route = `${method} ${path}`;
    if (route === "GET /user/me") return this.registered ? json(this.user) : json({ message: "Not found" }, 404);
    if (route === "PUT /user/me") {
      this.registered = true;
      return json(this.user);
    }
    if (route === "DELETE /user/me") {
      this.accountDeletionsLeft--;
      if (this.accountDeletionsLeft > 0) return new Response(null, { status: 202 });
      this.registered = false;
      return new Response(null, { status: 204 });
    }
    if (route === "PUT /user/me/profile") {
      Object.assign(this.user, body);
      return json(this.user);
    }
    if (route === "PUT /user/me/tournamentEmails") {
      this.user.tournamentEmails = (body as { isOn: boolean }).isOn;
      return new Response(null, { status: 204 });
    }
    if (route === "GET /user/me/lifetimeStats") return json(this.lifetimeStats);
    const historyPage = path.match(/^\/user\/me\/matches(?:\?cursor=(\d+))?$/);
    if (method === "GET" && historyPage) {
      // The cursor here is just where the next page starts; the real one is opaque.
      const start = Number(historyPage[1] ?? 0);
      const end = start + this.historyPageSize;
      return json({
        // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the list leaves the legs out
        matches: this.history.slice(start, end).map(({ legs, ...entry }) => entry),
        nextCursor: end < this.history.length ? String(end) : null,
      });
    }
    const historyMatch = path.match(/^\/user\/me\/matches\/([^/?]+)$/);
    if (method === "GET" && historyMatch) {
      const match = this.history.find((entry) => entry.matchId === decodeURIComponent(historyMatch[1]));
      return match ? json(match) : json({ message: "Not found" }, 404);
    }
    if (route === "POST /practice/roundTheBoard") {
      const game = body as { gameId: string; dartsPerDouble: number[] };
      this.roundTheBoardGames.push(game);
      // Straight into the history, as match-completion-service would put it a moment later.
      const totalDarts = game.dartsPerDouble.reduce((total, darts) => total + darts, 0);
      this.roundTheBoardHistory.unshift({ ...game, completedAt: new Date().toISOString(), totalDarts });
      return new Response(null, { status: 202 });
    }
    const roundTheBoardPage = path.match(/^\/practice\/roundTheBoard\/history(?:\?cursor=(\d+))?$/);
    if (method === "GET" && roundTheBoardPage) {
      // As for the match history: the cursor here is just where the next page starts.
      const start = Number(roundTheBoardPage[1] ?? 0);
      const end = start + this.historyPageSize;
      return json({
        games: this.roundTheBoardHistory.slice(start, end),
        nextCursor: end < this.roundTheBoardHistory.length ? String(end) : null,
        // As match-completion keeps it: the fewest darts of every game, not just this page's.
        bestTotalDarts:
          this.roundTheBoardHistory.length === 0
            ? null
            : Math.min(...this.roundTheBoardHistory.map((game) => game.totalDarts)),
      });
    }
    if (route === "POST /practice/bobs27") {
      const game = body as { gameId: string; hitsPerDouble: number[] };
      this.bobs27Games.push(game);
      this.bobs27History.unshift({ ...game, completedAt: new Date().toISOString(), score: scoreOf(game.hitsPerDouble) });
      return new Response(null, { status: 202 });
    }
    const bobs27Page = path.match(/^\/practice\/bobs27\/history(?:\?cursor=(\d+))?$/);
    if (method === "GET" && bobs27Page) {
      const start = Number(bobs27Page[1] ?? 0);
      const end = start + this.historyPageSize;
      // As match-completion keeps it: the highest score of every game, but for busts.
      const scores = this.bobs27History.map((game) => game.score).filter((score) => score > 0);
      return json({
        games: this.bobs27History.slice(start, end),
        nextCursor: end < this.bobs27History.length ? String(end) : null,
        bestScore: scores.length === 0 ? null : Math.max(...scores),
      });
    }
    if (route === "POST /practice/finish121") {
      const game = body as { gameId: string; attempts: number[] };
      this.finish121Games.push(game);
      this.finish121History.unshift(finish121HistoryGame(game.gameId, new Date().toISOString(), game.attempts));
      return new Response(null, { status: 202 });
    }
    const finish121Page = path.match(/^\/practice\/finish121\/history(?:\?cursor=(\d+))?$/);
    if (method === "GET" && finish121Page) {
      const start = Number(finish121Page[1] ?? 0);
      const end = start + this.historyPageSize;
      // As match-completion keeps it: the highest checkout of every game, then the fewest attempts.
      const [best] = this.finish121History
        .flatMap((game) => highestOf(game.attempts) ?? [])
        .sort((a, b) => b.checkout - a.checkout || a.attempts - b.attempts);
      return json({
        games: this.finish121History.slice(start, end),
        nextCursor: end < this.finish121History.length ? String(end) : null,
        best: best ?? null,
      });
    }
    if (route === "POST /practice/cricket") {
      const game = body as FakeMatchEngine["cricketGames"][number];
      this.cricketGames.push(game);
      this.cricketHistory.unshift(cricketHistoryGame(game.gameId, new Date().toISOString(), game));
      return new Response(null, { status: 202 });
    }
    const cricketPage = path.match(/^\/practice\/cricket\/history(?:\?cursor=(\d+))?$/);
    if (method === "GET" && cricketPage) {
      const start = Number(cricketPage[1] ?? 0);
      const end = start + this.historyPageSize;
      // As match-completion keeps it: the highest MPR of every game, won or lost, in hundredths.
      const mprs = this.cricketHistory.map(({ marks, darts }) => Math.round((marks / darts) * 300));
      return json({
        games: this.cricketHistory.slice(start, end),
        nextCursor: end < this.cricketHistory.length ? String(end) : null,
        best: mprs.length === 0 ? null : Math.max(...mprs),
      });
    }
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

  /** A code to pair a board with, as its organiser's screen shows. */
  offerPairing({ tournamentId }: FakeTournament, board: number): string {
    const code = `${tournamentId}.${board}.code-${++this.pairings}`;
    this.codes.push(code);
    return code;
  }

  /** The routes of the devices that score boards, which send a board's token rather than a user's. */
  private answerDevice(method: string, path: string, body: unknown, authorization = ""): Response {
    const unauthorized = json({ message: "Unauthorized" }, 401);
    const find = (id: string) => this.tournaments.find(({ tournamentId }) => tournamentId === id);
    const now = new Date().toISOString();
    if (path === "/boards/pair") {
      const { pairing } = body as { pairing: string };
      const [id, board] = pairing.split(".");
      const tournament = find(id!);
      if (!this.codes.includes(pairing) || tournament === undefined) return unauthorized;
      this.codes = this.codes.filter((code) => code !== pairing);
      const token = `${id}.${board}.token-${pairing.split("-").at(-1)}`;
      (tournament.tokens ??= {})[Number(board)] = token;
      (tournament.paired ??= {})[Number(board)] = { pairedAt: now, lastSeenAt: now };
      return json({ token });
    }
    const token = authorization.replace(/^Board /, "");
    const [id, number] = token.split(".");
    const board = Number(number);
    const tournament = find(id!);
    if (tournament?.tokens?.[board] !== token) return unauthorized;
    const index = Number(path.split("/")[3]);
    const conflict = json({ message: "Conflict" }, 409);
    if (method === "GET") return json(boardView(tournament, board));
    if (method === "PUT" && path.endsWith("/visits")) {
      // The leg under way, for viewers (tournament-live-viewing, D5): only a newer one replaces it.
      if (tournament.scoring?.liveViewing !== true) return json({ message: "Not Found" }, 404);
      return saveVisits(tournament, board, index, body as FakeCurrentLeg) ? new Response(null, { status: 204 }) : conflict;
    }
    if (method === "PUT") {
      return saveOnBoard(tournament, board, index, body as MatchData) ? new Response(null, { status: 204 }) : conflict;
    }
    const { firstThrower } = body as { firstThrower: Side };
    return startOnBoard(tournament, board, index, firstThrower) ? json(boardView(tournament, board)) : conflict;
  }

  private answerInvitation(action: string, code: string): Response {
    const caller = this.user.idpSubject;
    const tournament = this.tournaments.find(({ invitations = [] }) => invitations.some((invitation) => invitation.code === code));
    if (tournament === undefined) return json({ message: "Not Found" }, 404);
    const { tournamentId, name } = tournament;
    const isAdministrator = runs(tournament, caller);
    if (action === "check") return json({ tournamentId, name, isAdministrator });
    if (!isAdministrator) {
      tournament.others = [...(tournament.others ?? []), { adminId: `admin-${caller}`, subject: caller, name: "New Helper" }];
      tournament.invitations = tournament.invitations!.filter((invitation) => invitation.code !== code);
      tournament.version++;
    }
    return json(view(tournament, caller));
  }

  private answerTournaments(method: string, path: string, body: unknown): Response {
    const url = new URL(path, MATCH_ENGINE_URL);
    const segments = url.pathname.split("/").slice(1).map(decodeURIComponent);
    const caller = this.user.idpSubject;
    const page = (tournaments: FakeTournament[]) => {
      // As for the histories: the cursor here is just where the next page starts.
      const start = Number(url.searchParams.get("cursor") ?? 0);
      const end = start + this.tournamentPageSize;
      return json({
        tournaments: tournaments.slice(start, end).map(summary),
        nextCursor: end < tournaments.length ? String(end) : null,
      });
    };

    if (method === "GET" && url.pathname === "/venues") return json({ venues: venuesOf(this.tournaments) });
    if (method === "GET" && segments[0] === "venues" && segments[2] === "tournaments") {
      return page(latestFirst(this.tournaments.filter((tournament) => tournament.venueKey === segments[1])));
    }
    if (method === "GET" && url.pathname === "/tournaments") {
      const tab = url.searchParams.get("tab") ?? "";
      if (!["live", "upcoming", "results"].includes(tab)) return json({ message: "Bad Request" }, 400);
      return page(inTab(this.tournaments, tab));
    }
    if (method === "POST" && url.pathname === "/tournaments") {
      const request = body as CreateTournamentRequest;
      const existing = this.tournaments.find((tournament) => tournament.tournamentId === request.tournamentId);
      if (existing) return json(view(existing, caller), 201);
      if (!this.tournamentCodes.includes(request.code)) return json({ message: "Forbidden" }, 403);
      this.tournamentCodes = this.tournamentCodes.filter((code) => code !== request.code);
      const venueKey = normaliseKey(request.venueName);
      const venue = venuesOf(this.tournaments).find((known) => known.venueKey === venueKey);
      const tournament: FakeTournament = {
        tournamentId: request.tournamentId,
        creatorSubject: caller,
        creatorName: this.user.name || "A Dartsy player",
        name: request.name,
        venueKey,
        venueName: venue?.displayName ?? request.venueName,
        startsAt: request.startsAt,
        format: request.format,
        players: request.players,
        ...(request.scoring && { scoring: request.scoring }),
        isRegistrationOpen: request.isRegistrationOpen,
        ...(request.maxPlayers !== undefined && { maxPlayers: request.maxPlayers }),
        ...(request.groupStage && { isPublic: request.isPublic ?? true }),
        lines: [],
        results: [],
        version: 1,
      };
      if (request.groupStage) setUndrawnGroups(tournament, request.groupStage);
      this.tournaments.push(tournament);
      return json(view(tournament, caller), 201);
    }

    const tournament = this.tournaments.find((stored) => stored.tournamentId === segments[1]);
    if (segments[0] !== "tournaments" || tournament === undefined) return json({ message: "Not Found" }, 404);
    if (method === "GET" && segments.length === 2) return json(view(tournament, caller));
    if (method === "GET" && segments[2] === "champion") {
      return tournament.championStats ? json(tournament.championStats) : json({ message: "Not Found" }, 404);
    }
    if (method === "GET" && segments[2] === "matches" && segments[4] === "live") {
      const live = liveView(tournament, Number(segments[3]));
      return live ? json(live) : json({ message: "Not Found" }, 404);
    }
    if (method === "GET" && segments[2] === "matches" && segments[4] === "stats") {
      const stats = tournament.stats?.[Number(segments[3])];
      return stats ? json(stats) : json({ message: "Not Found" }, 404);
    }
    if (segments[2] === "registration") {
      const own = changeOwn(tournament, method, caller, (body as { name: string } | undefined)?.name ?? "");
      return own === true ? json(view(tournament, caller)) : json({ message: "Refused" }, own);
    }
    if (!runs(tournament, caller)) return json({ message: "Forbidden" }, 403);
    const isCreator = tournament.creatorSubject === caller;
    if (segments[2] === "administrators") {
      const removed = tournament.others?.find(({ adminId }) => adminId === segments[3]);
      if (removed === undefined) return json({ message: "Not Found" }, 404);
      if (!isCreator && removed.subject !== caller) return json({ message: "Forbidden" }, 403);
      tournament.others = tournament.others!.filter((other) => other !== removed);
      tournament.version++;
      return json(view(tournament, caller));
    }
    if (!isCreator && (segments[2] === "invitations" || (method === "DELETE" && segments.length === 2))) {
      return json({ message: "Forbidden" }, 403);
    }
    if (segments[2] === "invitations") {
      const { invitations = [], tournamentId } = tournament;
      tournament.version++;
      if (method === "DELETE") {
        tournament.invitations = invitations.filter(({ invitationId }) => invitationId !== segments[3]);
        return json(view(tournament, caller));
      }
      const code = tournamentInvitationCode(tournamentId);
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const invitation = { invitationId: `i${tournament.version}`, code, createdAt: new Date().toISOString(), expiresAt };
      tournament.invitations = [...invitations, invitation];
      return json({ code, tournament: view(tournament, caller) }, 201);
    }
    if (segments[2] === "boards" && segments[4] === "pairing") {
      const board = Number(segments[3]);
      if (method === "DELETE") {
        delete tournament.paired?.[board];
        delete tournament.tokens?.[board];
        return new Response(null, { status: 204 });
      }
      const pairing = this.offerPairing(tournament, board);
      return json({ pairing, expiresAt: new Date(Date.now() + 120_000).toISOString() }, 201);
    }
    if (method === "DELETE" && segments.length === 2) {
      this.tournaments = this.tournaments.filter((stored) => stored !== tournament);
      return new Response(null, { status: 204 });
    }
    // None of these names a version (spec: tournament-registration, D33).
    const players = changePlayers(tournament, method, segments, body);
    if (typeof players === "number") return json({ message: "Refused" }, players);
    if (players) {
      tournament.version++;
      return json(view(tournament, caller));
    }
    const change = body as {
      expectedVersion: number;
      result?: Result | null;
      name?: string;
      to?: Destination;
      boardCount?: number;
      isPublic?: boolean;
      seats?: number[];
      marker?: number | "volunteer";
    } & Partial<TournamentEdit>;
    if (change.expectedVersion !== tournament.version) return json({ message: "Conflict" }, 409);
    if (method === "PUT" && segments.length === 2) {
      if (tournament.players === undefined) return json({ message: "Bad Request" }, 400);
      tournament.startsAt = change.startsAt!;
      if (change.groupStage) {
        tournament.format = change.format!;
        setUndrawnGroups(tournament, change.groupStage);
      } else {
        tournament.maxPlayers = change.maxPlayers!;
        settlePlayers(tournament);
      }
    } else if (method === "POST" && segments[2] === "draw") {
      if (tournament.players === undefined) return json({ message: "Bad Request" }, 400);
      if (tournament.groupStage) {
        drawGroupStage(tournament);
      } else {
        tournament.lines = drawInOrder(tournament.players);
        tournament.results = Array(tournament.lines.length - 1).fill(null);
        delete tournament.players;
        delete tournament.registrations;
      }
    } else if (method === "PUT" && segments[2] === "boards") {
      tournament.scoring!.boardCount = change.boardCount!;
    } else if (method === "PUT" && segments[2] === "visibility") {
      tournament.isPublic = change.isPublic!;
    } else if (method === "PUT" && segments[4] === "schedule") {
      moveInSchedule(tournament, Number(segments[3]), change.to!);
    } else if (method === "PUT" && segments[4] === "bull") {
      recordInGroupStage(tournament, change.seats!);
    } else if (method === "PUT" && segments[4] === "marker") {
      chooseInGroupStage(tournament, Number(segments[3]), change.marker!);
    } else if (method === "DELETE" && segments[2] === "players") {
      removeFromGroupStage(tournament, Number(segments[3]));
    } else if (method === "PUT" && segments[2] === "matches") {
      const index = Number(segments[3]);
      tournament.results[index] = change.result!;
      // A result entered over one a board scored takes its stats with it.
      if (tournament.stats && index in tournament.stats) {
        delete tournament.stats[index];
        tournament.corrected = [...(tournament.corrected ?? []), index];
      }
    } else if (method === "PUT" && segments[2] === "players") {
      if (tournament.groupStage) renameSeat(tournament.groupStage, Number(segments[3]), change.name!);
      else tournament.lines[Number(segments[3])] = change.name!;
    } else {
      return json({ message: `No route for ${method} ${path}` }, 500);
    }
    fillBoards(tournament);
    tournament.version++;
    return json(view(tournament, caller));
  }
}

/**
 * A completed match as GET /user/me/matches/{matchId} returns it: Alice beat Bob 2-1 in a best of 3 from 501, every
 * leg recorded. Leg 1: Alice threw first and checked out 120 with 2 darts, Bob left on 211. Leg 2: Bob threw first and
 * won, Alice left on 261. Leg 3: Alice threw first and checked out 40 with 1 dart, Bob left on 321.
 */
export function historyMatch(
  matchId: string,
  completedAt: string,
  change: Partial<MatchHistoryDetail> = {},
): MatchHistoryDetail {
  const player = (name: string, location: string, legsWon: number, totalMatchScore: number, totalMatchDartsThrown: number) => ({
    name,
    location,
    legsWon,
    highestCheckout: legsWon > 1 ? 120 : 80,
    bestLeg: legsWon > 1 ? 13 : 15,
    oneHundredAndEightyCount: legsWon > 1 ? 1 : 0,
    oneHundredAndFortyCount: 2,
    oneHundredCount: 3,
    totalMatchScore,
    totalMatchDartsThrown,
    firstNineScore: legsWon > 1 ? 800 : 600,
    firstNineDartsThrown: 27,
  });
  return {
    matchId,
    completedAt,
    initialStartingScore: 501,
    totalLegs: 3,
    won: true,
    opponentIsBot: false,
    player: player("Alice", "GB", 2, 1242, 39),
    opponent: player("Bob", "none", 1, 971, 39),
    legs: [
      { starter: "initiator", winner: "initiator", checkoutDarts: 2, initiator: [100, 140, 60, 81, 120], challenged: [60, 45, 100, 85], dartsAtDouble: { initiator: 2, challenged: 0 } },
      { starter: "challenged", winner: "challenged", checkoutDarts: 3, initiator: [60, 60, 60, 60], challenged: [100, 100, 100, 121, 80], dartsAtDouble: { initiator: 0, challenged: 3 } },
      { starter: "initiator", winner: "initiator", checkoutDarts: 1, initiator: [180, 140, 100, 41, 40], challenged: [45, 0, 45, 90], dartsAtDouble: { initiator: 2, challenged: 0 } },
    ],
    ...change,
  };
}

/** A finished Round the Board game as GET /practice/roundTheBoard/history returns it: by default 81 darts. */
export function roundTheBoardHistoryGame(
  gameId: string,
  completedAt: string,
  dartsPerDouble: number[] = [3, 1, 5, 2, 4, 6, 1, 2, 8, 3, 2, 7, 1, 4, 3, 9, 2, 5, 3, 10],
): RoundTheBoardHistoryEntry {
  return { gameId, completedAt, totalDarts: dartsPerDouble.reduce((total, darts) => total + darts, 0), dartsPerDouble };
}

/** A finished Bob's 27 game as GET /practice/bobs27/history returns it: by default a hit at every target, for 497. */
export function bobs27HistoryGame(
  gameId: string,
  completedAt: string,
  hitsPerDouble: number[] = Array(21).fill(1),
): Bobs27HistoryEntry {
  return { gameId, completedAt, score: scoreOf(hitsPerDouble), hitsPerDouble };
}

/** A finished 121 Finish game as GET /practice/finish121/history returns it: by default 122, in 3 attempts. */
export function finish121HistoryGame(
  gameId: string,
  completedAt: string,
  attempts: number[] = [0, 6, 9],
): Finish121HistoryEntry {
  const highest = highestOf(attempts);
  return {
    gameId,
    completedAt,
    highestCheckout: highest?.checkout ?? null,
    attemptsToHighest: highest?.attempts ?? null,
    attempts,
  };
}

/** A finished Cricket game as GET /practice/cricket/history returns it: by default won in 8 darts against level 3. */
export function cricketHistoryGame(
  gameId: string,
  completedAt: string,
  { botLevel = 3, firstThrower = "player", visits = [["T20", "T19", "T18"], ["M", "M", "M"], ["T17", "T16", "T15"], ["M", "M", "M"], ["D25", "S25"]] }: {
    botLevel?: number;
    firstThrower?: Thrower;
    visits?: string[][];
  } = {},
): CricketHistoryEntry {
  const { standing, winner } = replay(firstThrower, visits);
  const { player, bot } = standing;
  return {
    gameId,
    completedAt,
    botLevel,
    firstThrower,
    won: winner === "player",
    darts: player.darts,
    marks: player.counted,
    points: player.points,
    botPoints: bot.points,
    visits,
  };
}
