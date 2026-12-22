import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type BoardClient, createBoardClient, type Lost, pairBoard } from "@/lib/board-client";
import { toScorer } from "@/lib/board-device";
import { MATCH_ENGINE_URL } from "@/lib/config";
import { newMatch } from "@/lib/match-requests";
import { applyVisit } from "@/lib/visit";

const TOKEN = "t-1.3.secret";
const VIEW = { tournamentName: "Friday Knockout", board: 3, liveViewing: false, state: "waiting" };
const match = newMatch("t-1:4:9", { idpSubject: "top", name: "Ann", location: "none" }, { initialScore: 501, legs: 3, player2Name: "Bob", player2Subject: "bottom" });
const LIVE = {
  ...VIEW,
  state: "live",
  match: { matchIndex: 4, top: "Ann", bottom: "Bob", round: "Final", bestOf: 3, startingScore: 501 },
  matchState: { ...match, currentLegStarterPlayerSubject: "top", currentTurnPlayerSubject: "top" },
};

const fetchMock = vi.fn<typeof fetch>();
const answer = (status: number, body?: unknown) =>
  fetchMock.mockImplementation(async () => new Response(body === undefined ? null : JSON.stringify(body), { status }));

let client: BoardClient;
let lost: Lost[];

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  client = createBoardClient();
  client.use(TOKEN);
  lost = [];
  client.listen((reason) => lost.push(reason));
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  vi.restoreAllMocks();
});

const REFUSALS = [
  [400, "invalid"],
  [401, "unpaired"],
  [409, "refused"],
  [429, "unavailable"],
  [500, "unavailable"],
] as const;

describe("pairBoard", () => {
  it("swaps the code for a token, sending no token of its own", async () => {
    answer(200, { token: TOKEN });

    expect(await pairBoard("t-1.3.code")).toEqual({ kind: "ok", value: TOKEN });
    expect(fetchMock).toHaveBeenCalledWith(`${MATCH_ENGINE_URL}/boards/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"pairing":"t-1.3.code"}',
      signal: expect.any(AbortSignal),
    });
  });

  it.each(REFUSALS)("says a %i is %s", async (status, kind) => {
    answer(status, {});
    expect(await pairBoard("t-1.3.code")).toEqual({ kind });
  });

  it("never logs the code", async () => {
    answer(401, {});
    await pairBoard("t-1.3.code-secret");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("code-secret");
  });
});

describe("asking what the board has to show", () => {
  it("sends the board's token, and reads the answer", async () => {
    answer(200, VIEW);

    expect(await client.view()).toEqual({ kind: "ok", value: VIEW });
    expect(fetchMock).toHaveBeenCalledWith(`${MATCH_ENGINE_URL}/board`, {
      method: "GET",
      headers: { Authorization: `Board ${TOKEN}` },
      signal: expect.any(AbortSignal),
    });
  });

  it("is unavailable if there's no answer, or not one it can read", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await client.view()).toEqual({ kind: "unavailable" });
    answer(200, { state: "new" });
    expect(await client.view()).toEqual({ kind: "unavailable" });
    expect(lost).toEqual([]);
  });

  it("gives up on a request that hangs", async () => {
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
    fetchMock.mockImplementation(async (_, init) => {
      init!.signal!.throwIfAborted();
      return new Response();
    });
    expect(await client.view()).toEqual({ kind: "unavailable" });
    expect(AbortSignal.timeout).toHaveBeenCalledWith(15_000);
  });

  it("says the device is unpaired on a 401, unless its token has been replaced since", async () => {
    answer(401, {});
    expect(await client.view()).toEqual({ kind: "unpaired" });
    expect(lost).toEqual(["unpaired"]);

    const asked = client.view();
    client.use("t-1.3.newer");
    await asked;
    expect(lost).toEqual(["unpaired"]);
  });

  it("tells only the latest listener, until it stops listening", async () => {
    answer(401, {});
    const first = client.listen(() => lost.push("stopped"));
    const stop = client.listen((reason) => lost.push(reason));
    first();
    await client.view();
    expect(lost).toEqual(["unpaired"]);
    stop();
    await client.view();
    expect(lost).toEqual(["unpaired"]);
  });
});

describe("starting a match", () => {
  it("says who throws first, and reads the match as the scorer has it", async () => {
    answer(200, LIVE);

    expect(await client.start(4, "top")).toEqual({ kind: "ok", value: { ...LIVE, matchState: match, seq: 0 } });
    expect(fetchMock.mock.calls[0]).toMatchObject([
      `${MATCH_ENGINE_URL}/board/matches/4/start`,
      { method: "POST", body: '{"firstThrower":"top"}', headers: { Authorization: `Board ${TOKEN}` } },
    ]);
  });

  it("is refused without being stopped when the match has moved", async () => {
    answer(409, {});
    expect(await client.start(4, "top")).toEqual({ kind: "refused" });
    expect(lost).toEqual([]);
  });
});

describe("the board's match server", () => {
  it("saves the match to its place in the bracket, as the server has it", async () => {
    answer(204);

    expect(await client.server.save(match)).toBe("saved");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect([url, init!.method]).toEqual([`${MATCH_ENGINE_URL}/board/matches/4`, "PUT"]);
    expect(JSON.parse(init!.body as string)).toEqual(LIVE.matchState);
  });

  it.each([
    [400, "rejected", []],
    [401, "failed", ["unpaired"]],
    [409, "rejected", ["stopped"]],
    [429, "failed", []],
    [500, "failed", []],
  ] as const)("a save answered with %i is %s, and says %o", async (status, outcome, reasons) => {
    answer(status, {});
    expect(await client.server.save(match)).toBe(outcome);
    expect(lost).toEqual(reasons);
  });

  it("saves, though nobody is listening", async () => {
    const quiet = createBoardClient();
    for (const [status, outcome] of [[401, "failed"], [409, "rejected"]] as const) {
      answer(status, {});
      expect(await quiet.server.save(match)).toBe(outcome);
    }
  });

  it("settles once the save on its way has finished", async () => {
    let finish!: (response: Response) => void;
    fetchMock.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await client.settled();
    void client.server.save(match);
    const settled = vi.fn();
    const waiting = client.settled().then(settled);
    await new Promise((resolve) => setTimeout(resolve));
    expect(settled).not.toHaveBeenCalled();

    finish(new Response(null, { status: 204 }));
    await waiting;
    expect(settled).toHaveBeenCalled();
  });

  it("finds its match while it's live on the board", async () => {
    answer(200, LIVE);
    expect(await client.server.fetch("t-1:4:9")).toEqual({ kind: "found", match: toScorer(LIVE.matchState) });
  });

  it.each([
    ["another attempt is live", 200, LIVE, "t-1:4:8"],
    ["nothing is", 200, VIEW, "t-1:4:9"],
    ["the device is unpaired", 401, {}, "t-1:4:9"],
  ] as const)("says it's gone if %s", async (_, status, body, matchId) => {
    answer(status, body);
    expect(await client.server.fetch(matchId)).toEqual({ kind: "gone" });
  });

  it("doesn't say it's gone when it couldn't ask", async () => {
    answer(500, {});
    expect(await client.server.fetch("t-1:4:9")).toEqual({ kind: "unavailable" });
  });
});

describe("visits for viewers (tournament-live-viewing, D12)", () => {
  const playing = { ...match, currentLegStarterPlayerSubject: "user1_subject", currentTurnPlayerSubject: "user2_subject" };
  const visited = applyVisit(playing, "player1", { kind: "score", score: 60, dartsAtDouble: 0 });
  const visitCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/visits"));

  it("sends each change's leg once the board says its tournament has live viewing", async () => {
    answer(200, VIEW);
    await client.view();
    client.offerVisits(visited);
    await client.visitsSettled();
    expect(visitCalls()).toEqual([]);

    answer(200, { ...VIEW, liveViewing: true });
    await client.view();
    answer(204);
    client.offerVisits(visited);
    await client.visitsSettled();

    const [[url, init]] = visitCalls();
    expect(url).toBe(`${MATCH_ENGINE_URL}/board/matches/4/visits`);
    expect(init).toMatchObject({ method: "PUT", headers: { Authorization: `Board ${TOKEN}`, "Content-Type": "application/json" } });
    expect(JSON.parse(String(init!.body))).toMatchObject({ attempt: 9, starter: "top", visits: { top: [{ score: 60, dartsAtDouble: 0 }], bottom: [] } });
    // A board that isn't live has kept no send to go above.
    expect(JSON.parse(String(init!.body)).seq).toBeGreaterThan(0);
  });

  it("goes above the last send the board kept, as a live match's view says (tournament-live-viewing, D18)", async () => {
    const currentLeg = { starter: "top", visits: { top: [{ score: 60, dartsAtDouble: 0 }], bottom: [] }, seq: Date.now() + 60_000 };
    answer(200, { ...LIVE, liveViewing: true, currentLeg });
    await client.view();
    answer(204);
    client.offerVisits(applyVisit(visited, "player2", { kind: "score", score: 41, dartsAtDouble: 0 }));
    await client.visitsSettled();

    expect(JSON.parse(String(visitCalls()[0]![1]!.body))).toMatchObject({ seq: currentLeg.seq + 1 });
  });

  it("sends nothing before it has a board", async () => {
    const fresh = createBoardClient();
    fresh.offerVisits(visited);
    await fresh.visitsSettled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is settled once the leg it's sending has been answered", async () => {
    answer(200, { ...VIEW, liveViewing: true });
    await client.view();
    let respond: (response: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => (respond = resolve)));
    let isSettled = false;

    client.offerVisits(visited);
    void client.visitsSettled().then(() => (isSettled = true));
    await new Promise((resolve) => setTimeout(resolve));
    expect(isSettled).toBe(false);
    respond(new Response(null, { status: 204 }));
    await vi.waitFor(() => expect(isSettled).toBe(true));
  });

  it("learns it from a match it starts too, and forgets it for another board", async () => {
    answer(200, { ...LIVE, liveViewing: true });
    await client.start(4, "top");
    answer(204);
    client.offerVisits(visited);
    await client.visitsSettled();
    expect(visitCalls()).toHaveLength(1);

    client.use("t-1.4.secret");
    client.offerVisits(applyVisit(visited, "player2", { kind: "score", score: 45, dartsAtDouble: 0 }));
    await client.visitsSettled();
    expect(visitCalls()).toHaveLength(1);
  });

  it("keeps scoring when one is refused: the board has moved on, or a newer one got there first", async () => {
    answer(200, { ...VIEW, liveViewing: true });
    await client.view();
    client.use(TOKEN);
    answer(409, {});
    client.offerVisits(visited);
    await client.visitsSettled();

    expect(visitCalls()).toHaveLength(1);
    expect(lost).toEqual([]);
  });
});
