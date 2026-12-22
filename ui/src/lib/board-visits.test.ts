import { describe, expect, it, vi } from "vitest";
import { createVisitSender, currentLegOf, type VisitsBody } from "@/lib/board-visits";
import { newMatch } from "@/lib/match-requests";
import type { MatchData } from "@/lib/types";
import { applyVisit } from "@/lib/visit";

/** A board's match, as the scorer has it: Ann (top) against Bob (bottom), attempt 9 of match 4. */
const started = (firstThrower: "user1_subject" | "user2_subject" = "user1_subject"): MatchData => ({
  ...newMatch("t-1:4:9", { idpSubject: "top", name: "Ann", location: "none" }, { initialScore: 501, legs: 3, player2Name: "Bob", player2Subject: "bottom" }),
  currentLegStarterPlayerSubject: firstThrower,
  currentTurnPlayerSubject: firstThrower,
});
const scored = (match: MatchData, player: "player1" | "player2", score: number, dartsAtDouble = 0) =>
  applyVisit(match, player, { kind: "score", score, dartsAtDouble });

describe("currentLegOf (tournament-live-viewing, D12)", () => {
  it("gives the leg under way, player 1 as the board's top, with who threw first", () => {
    const match = scored(scored(started("user2_subject"), "player2", 60), "player1", 0, 2);

    expect(currentLegOf(match)).toEqual({
      attempt: 9,
      legs: { top: 0, bottom: 0 },
      starter: "bottom",
      visits: { top: [{ score: 0, dartsAtDouble: 2 }], bottom: [{ score: 60, dartsAtDouble: 0 }] },
    });
    expect(currentLegOf(scored(started(), "player1", 100))).toMatchObject({ starter: "top", visits: { top: [{ score: 100 }], bottom: [] } });
  });

  it("gives the legs each side has won", () => {
    const match = scored(started(), "player1", 45);
    match.initiatorUserMatchState.legsWon = 1;
    match.challengedUserMatchState.legsWon = 2;
    expect(currentLegOf(match)).toMatchObject({ legs: { top: 1, bottom: 2 } });
  });

  it("gives nothing before the first visit, for a leg just won, or once the match is over", () => {
    expect(currentLegOf(started())).toBeUndefined();
    const won = applyVisit(scored(started(), "player1", 180), "player2", { kind: "checkout", score: 40, darts: 1, dartsAtDouble: 1 });
    expect(currentLegOf(won)).toBeUndefined();
    expect(currentLegOf({ ...scored(started(), "player1", 60), matchStatus: "COMPLETED" })).toBeUndefined();
  });
});

describe("createVisitSender", () => {
  /** A send that waits until it's let go. */
  function sends() {
    const sent: { matchIndex: string; body: VisitsBody }[] = [];
    const releases: (() => void)[] = [];
    const send = vi.fn(
      (matchIndex: string, body: VisitsBody) =>
        new Promise<void>((resolve) => {
          sent.push({ matchIndex, body });
          releases.push(resolve);
        }),
    );
    const release = async () => {
      releases.shift()?.();
      await new Promise((resolve) => setTimeout(resolve));
    };
    return { sent, send, release };
  }

  it("sends the leg after each change, with the time as its sequence", async () => {
    const { sent, send, release } = sends();
    const sender = createVisitSender(send, () => 1000);
    const one = scored(started(), "player1", 60);

    sender.offer(one);
    await release();
    sender.offer(scored(one, "player2", 41));
    await release();

    expect(sent.map(({ matchIndex, body }) => [matchIndex, body.seq, body.visits.bottom.length])).toEqual([
      ["4", 1000, 0],
      ["4", 1001, 1],
    ]);
    expect(sent[0]!.body).toEqual({ ...currentLegOf(one), seq: 1000 });
    await sender.settled();
  });

  it("follows the clock when it's ahead, and never sends the same sequence twice", async () => {
    const { sent, send, release } = sends();
    const times = [5000, 4000, 9000];
    const sender = createVisitSender(send, () => times.shift()!);
    let match = started();
    for (const score of [60, 41, 100]) {
      match = scored(match, match.currentTurnPlayerSubject === "user1_subject" ? "player1" : "player2", score);
      sender.offer(match);
      await release();
    }
    expect(sent.map(({ body }) => body.seq)).toEqual([5000, 5001, 9000]);
  });

  it("goes above the last send the board kept, which another device's clock may have put ahead (tournament-live-viewing, D18)", async () => {
    const { sent, send, release } = sends();
    const sender = createVisitSender(send, () => 1000);
    sender.follow(5000);
    sender.follow(3000);
    const one = scored(started(), "player1", 60);

    sender.offer(one);
    await release();
    sender.offer(scored(one, "player2", 41));
    await release();

    expect(sent.map(({ body }) => body.seq)).toEqual([5001, 5002]);
  });

  it("sends nothing for a change that leaves the leg as it was, or with nothing to send", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const sender = createVisitSender(send, () => 1);
    const one = scored(started(), "player1", 60);

    for (const match of [started(), one, { ...one }, { ...one, matchStatus: "COMPLETED" as const }]) {
      sender.offer(match);
      await sender.settled();
    }

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("4", { ...currentLegOf(one), seq: 1 });
  });

  it("is settled only once nothing is on its way", async () => {
    const { send, release } = sends();
    const sender = createVisitSender(send, () => 1);
    let isSettled = false;
    await sender.settled();

    sender.offer(scored(started(), "player1", 60));
    void sender.settled().then(() => (isSettled = true));
    await new Promise((resolve) => setTimeout(resolve));
    expect(isSettled).toBe(false);
    await release();
    expect(isSettled).toBe(true);
  });

  it("sends the same leg of another match", async () => {
    const { send, release } = sends();
    const sender = createVisitSender(send, () => 1);
    const one = scored(started(), "player1", 60);

    sender.offer(one);
    await release();
    sender.offer({ ...one, matchId: "t-1:5:9" });

    expect(send).toHaveBeenLastCalledWith("5", expect.objectContaining({ seq: 2 }));
  });

  it("sends one at a time, and of the changes made meanwhile only the newest", async () => {
    const { sent, send, release } = sends();
    const sender = createVisitSender(send, () => 1);
    let match = scored(started(), "player1", 60);
    sender.offer(match);
    match = scored(match, "player2", 41);
    sender.offer(match);
    match = scored(match, "player1", 26);
    sender.offer(match);

    expect(sent).toHaveLength(1);
    await release();
    expect(sent).toHaveLength(2);
    expect(sent[1]!.body).toMatchObject({ seq: 3, visits: { top: [{ score: 60 }, { score: 26 }] } });
    await release();
    expect(sent).toHaveLength(2);
    await sender.settled();
  });

  it("carries on after a send that fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const send = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    const sender = createVisitSender(send, () => 1);
    const one = scored(started(), "player1", 60);

    sender.offer(one);
    await sender.settled();
    sender.offer(scored(one, "player2", 45));
    await sender.settled();

    expect(send).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalledWith("Couldn't send the leg's visits", expect.any(Error));
    vi.restoreAllMocks();
  });
});
