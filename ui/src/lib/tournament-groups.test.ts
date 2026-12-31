import { describe, expect, it } from "vitest";
import { type BracketMatch, drawnPlayers, lineOf, readTournament, type Tournament } from "@/lib/tournament";
import { findMatch } from "@/lib/tournament-boards";
import {
  allRounds,
  areGroupsPlayed,
  averageText,
  boardsNow,
  bullTies,
  groupMatches,
  groupOfRound,
  groupPath,
  groupRounds,
  heldMatches,
  hasMarkerChoice,
  isTournamentTab,
  knockoutWait,
  listed,
  markerDue,
  markerText,
  matchLock,
  markerChoices,
  movesFor,
  openingTab,
  removablePlayers,
  tableNotes,
  tabPath,
  tieKey,
  waitingForBoard,
} from "@/lib/tournament-groups";
import { groupResults, groupsTournament } from "@/test/fake-groups";
import { type FakeTournament, fakeTournament, view } from "@/test/fake-tournaments";

/*
 * 8 players in 2 groups (spec: group-tournaments). Group 1's matches are 3 Bob v Cat, 4 Ann v Dan, 5 Ann v Bob, 6 Cat v
 * Dan, 7 Ann v Cat and 8 Bob v Dan; Group 2's are 9 to 14, of Eve, Fay, Gus and Hal; the knockout's 0 to 2.
 */
const show = (...args: Parameters<typeof groupsTournament>) => view(groupsTournament(...args), "sub-bob");
const match = (tournament: Tournament, index: number) => findMatch(allRounds(tournament), index)!.match;
const TOP = { top: 2, bottom: 0 };
const BOTTOM = { top: 0, bottom: 2 };
const none = (): FakeTournament["results"] => Array(15).fill(null);
const live = (board: number) => ({ state: "live" as const, board, legs: { top: 1, bottom: 0 } });
/** Ann, Bob and Cat beat each other in a circle. */
const circle = () => groupResults().with(7, BOTTOM);
const knockoutAlone = () => view(fakeTournament({ scoring: { startingScore: 501, boardCount: 2 } }), "sub-bob");

describe("a tournament with groups", () => {
  it("is drawn once it has groups, though it has no knockout yet", () => {
    expect(readTournament(show())).toMatchObject({ status: "inProgress", rounds: [] });
    const undrawn = show({ players: ["Ann", "Bob"] }, { groups: [] });
    expect(readTournament(undrawn).status).toBe("upcoming");
    expect(() => readTournament({ ...show(), status: "upcoming" })).toThrow(/once it's drawn/);
    expect(() => readTournament({ ...undrawn, status: "inProgress" })).toThrow(/once it's drawn/);
  });

  it("has its players in seats, removed or not", () => {
    const tournament = show({}, { removed: [1] });
    expect(drawnPlayers(tournament).toSorted()).toEqual(["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"]);
    expect(["Ann", "Bob", "Hal", "Zed"].map((name) => lineOf(tournament, name))).toEqual([0, 1, 7, null]);
    expect(drawnPlayers(knockoutAlone()).toSorted()).toEqual(["Ann", "Bob", "Cat", "Dan"]);
    expect(drawnPlayers({ rounds: [] })).toEqual([]);
    // A bye isn't a player.
    expect(drawnPlayers(view(fakeTournament({ players: ["Ann", "Bob", "Cat"] }), ""))).toHaveLength(3);
  });

  it("has a round for each group, then the knockout's", () => {
    const tournament = show({ results: groupResults() });
    expect(allRounds(tournament).map(({ name, bestOf, matches }) => [name, bestOf, matches.length])).toEqual([
      ["Group 1", 3, 6],
      ["Group 2", 3, 6],
      ["Semi-finals", 3, 2],
      ["Final", 3, 1],
    ]);
    expect(groupRounds(knockoutAlone())).toEqual([]);
  });
});

describe("the tabs and addresses (D26, D49)", () => {
  it("opens on the groups until they've been played", () => {
    expect(openingTab(show())).toBe("groups");
    expect(openingTab(show({ results: groupResults().with(14, null) }))).toBe("groups");
    expect(openingTab(show({ results: groupResults() }))).toBe("knockout");
    expect(areGroupsPlayed(knockoutAlone())).toBe(true);
    // A removed player's matches aren't waited for: Dan's are 4, 6 and 8.
    expect(areGroupsPlayed(show({ results: groupResults().with(6, null) }, { removed: [3] }))).toBe(true);
  });

  it("has a tab or a group in its address", () => {
    expect(tabPath("a b", "now")).toBe("/tournament?id=a%20b&tab=now");
    expect(groupPath("a", 2)).toBe("/tournament?id=a&group=2");
    expect(["groups", "now", "knockout", "other", null].map(isTournamentTab)).toEqual([true, true, true, false, false]);
  });

  it.each([
    ["Group 2 · Match 4 of 15", 2],
    ["Quarter-finals", null],
    ["The Group 2", null],
    [undefined, null],
  ])("finds the group in the round %j", (round, group) => {
    expect(groupOfRound(round)).toBe(group);
  });
});

describe("knockoutWait (D23)", () => {
  it("says what it's waiting for", () => {
    expect(knockoutWait(show().groupStage!)).toBe("The knockout draw will be shown once every group match has been played.");
    expect(knockoutWait(show({ results: circle() }).groupStage!)).toBe("Waiting for nearest the bull in Group 1.");
    const both = circle().with(13, BOTTOM);
    expect(knockoutWait(show({ results: both }).groupStage!)).toBe("Waiting for nearest the bull in Group 1 and Group 2.");
  });
});

describe("under a table", () => {
  const notes = (...args: Parameters<typeof show>) => tableNotes(show(...args).groupStage!.groups[0]!);

  it("says who has to throw for the bull, who has, and who was removed", () => {
    expect(notes()).toEqual([]);
    expect(notes({ results: circle() })).toEqual(["Nearest the bull needed: Ann, Bob and Cat."]);
    expect(notes({ results: circle() }, { bulls: [[2, 0, 1]], removed: [3] })).toEqual([
      "Decided by nearest the bull: Cat, Ann and Bob.",
      "Dan was removed. None of their matches count.",
    ]);
  });

  it("says who averages separated, before who has to throw for the bull", () => {
    const even = { top: [60, 3] as [number, number], bottom: [60, 3] as [number, number] };
    // Bob v Cat, Ann v Bob: Ann's average is the highest, then Cat's.
    const totals = { 3: even, 5: { ...even, top: [100, 3] as [number, number], bottom: [30, 3] as [number, number] } };
    expect(notes({ results: circle() }, { totals })).toEqual(["Level after head to head, so separated by 3-dart average: Ann, Cat and Bob."]);
    const twoLevel = { 3: even, 5: { ...even, bottom: [30, 3] as [number, number] } };
    expect(notes({ results: circle() }, { totals: twoLevel })).toEqual([
      "Level after head to head, so separated by 3-dart average: Ann, Cat and Bob.",
      "Nearest the bull needed: Ann and Cat.",
    ]);
  });

  it("lists names, and averages to 2 decimal places", () => {
    expect([[], ["Ann"], ["Ann", "Bob"], ["Ann", "Bob", "Cat"]].map(listed)).toEqual(["", "Ann", "Ann and Bob", "Ann, Bob and Cat"]);
    expect([54.2, 0, null].map((average) => averageText({ average }))).toEqual(["54.20", "0.00", "–"]);
  });
});

describe("groupMatches (D47)", () => {
  it("has the match being played first, then the rest in order, and the latest result first", () => {
    const tournament = show({ results: none().with(5, TOP).with(3, TOP), schedule: { 6: live(1) } }, { finished: [5, 3] });
    const { fixtures, results } = groupMatches(tournament.groupStage!.groups[0]!);
    expect(fixtures.map(({ index }) => index)).toEqual([6, 4, 7, 8]);
    expect(results.map(({ index }) => index)).toEqual([3, 5]);
  });

  it("leaves out those of a player who was removed", () => {
    const { fixtures, results } = groupMatches(show({ results: none().with(4, TOP).with(3, TOP) }, { removed: [3] }).groupStage!.groups[0]!);
    expect(fixtures.map(({ index }) => index)).toEqual([5, 7]);
    expect(results.map(({ index }) => index)).toEqual([3]);
  });
});

describe("boardsNow (D28)", () => {
  const now = (tournament: Tournament) =>
    boardsNow(tournament).map(({ board, live, next, idle }) => [board, live && `${live.round.name}: ${live.match.index}`, next && `${next.round.name}: ${next.match.index}`, idle]);

  it("has the match being played and the next, or the one waiting to start", () => {
    expect(now(show({ schedule: { 3: live(1) } }))).toEqual([
      [1, "Group 1: 3", "Group 1: 4", null],
      [2, null, "Group 2: 9", null],
    ]);
  });

  it("says why a board has nothing to play", () => {
    const groupDone = groupResults().fill(null, 9);
    expect(now(show({ results: groupDone }))[0]).toEqual([1, null, null, "Group 1 has finished."]);
    const onlyHeld = groupDone.with(8, null);
    expect(now(show({ results: onlyHeld, schedule: { 8: { state: "held" } } }))[0]).toEqual([1, null, null, "Its matches are on hold."]);
    // Bob v Dan is played on Board 2, whose group has finished, and Cat v Dan can't be until it's done.
    const elsewhere = groupResults().with(6, null).with(8, null);
    expect(now(show({ results: elsewhere, schedule: { 8: live(2) } }))).toEqual([
      [1, null, null, "Waiting for a result on another board."],
      [2, "Group 1: 8", null, null],
    ]);
    // Not every one of those left is on hold.
    const some = groupResults().with(5, null).with(6, null).with(8, null);
    expect(now(show({ results: some, schedule: { 8: live(2), 5: { state: "held" } } }))[0]![3]).toBe("Waiting for a result on another board.");
    expect(now(show({ results: circle() })).map(([, , , idle]) => idle)).toEqual(["Waiting for the knockout.", "Waiting for the knockout."]);
  });

  it("goes on to the knockout", () => {
    expect(now(show({ results: groupResults([null, TOP, null]), schedule: { 0: live(1) } }))).toEqual([
      [1, "Semi-finals: 0", null, null],
      [2, null, null, "Waiting for a result."],
    ]);
    expect(now(show({ results: groupResults([TOP, TOP, null]), schedule: { 2: live(1) } }))[1]).toEqual([2, null, null, "No more matches."]);
  });

  it("has a closed board until its last match ends, after the open ones", () => {
    const scoring = { startingScore: 501, boardCount: 1, liveViewing: true as const };
    const closing = show({ results: groupResults(), scoring, schedule: { 0: live(4), 1: live(3) } });
    expect(now(closing).map(([board]) => board)).toEqual([1, 3, 4]);
    expect(boardsNow({ rounds: [], scoring: null })).toEqual([]);
    const alone = view(fakeTournament({ scoring: { ...scoring, boardCount: 2 }, results: [null, TOP, null], schedule: { 0: live(1) } }), "");
    expect(now(alone)).toEqual([[1, "Semi-finals: 0", null, null], [2, null, null, "Waiting for a result."]]);
    // With more rounds, a semi-final being ready doesn't mean there's nothing to come.
    const players = ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"];
    const held = { state: "held" as const };
    const eight = { players, scoring: { ...scoring, boardCount: 2 }, results: [TOP, TOP, null, null, null, null, null], schedule: { 2: held, 3: held, 4: live(1) } };
    expect(now(view(fakeTournament(eight), ""))[1]).toEqual([2, null, null, "Waiting for a result."]);
    // More boards than groups.
    const more = show({ results: groupResults().with(3, null), scoring: { ...scoring, boardCount: 3 } });
    expect(now(more)[2]).toEqual([3, null, null, "Waiting for the knockout."]);
  });
});

describe("waitingForBoard (D28)", () => {
  it("is the knockout's ready matches that aren't on one, nor on hold", () => {
    const scoring = { startingScore: 501, boardCount: 1, liveViewing: true as const };
    const waiting = (tournament: Tournament) => waitingForBoard(tournament).map(({ round, match }) => `${round.name}: ${match.index}`);
    expect(waiting(show({ results: groupResults(), scoring }))).toEqual(["Semi-finals: 1"]);
    expect(waiting(show({ results: groupResults(), schedule: { 0: { state: "held" }, 1: live(1) } }))).toEqual([]);
    expect(waiting(show())).toEqual([]);
  });
});

describe("heldMatches (D28)", () => {
  it("is every match on hold, the groups' first", () => {
    const held = (tournament: Tournament) => heldMatches(tournament).map(({ round, match }) => `${round.name}: ${match.index}`);
    expect(held(show())).toEqual([]);
    expect(held(show({ schedule: { 10: { state: "held" }, 5: { state: "held" }, 3: live(1) } }))).toEqual(["Group 1: 5", "Group 2: 10"]);
    expect(held(show({ results: groupResults(), schedule: { 0: { state: "held" }, 1: live(1) } }))).toEqual(["Semi-finals: 0"]);
  });
});

describe("markerText (D46)", () => {
  it.each([
    [{ kind: "player", seat: 1, name: "Bob" }, "Marker: Bob"],
    [{ kind: "volunteer" }, "Marker: a volunteer"],
    [{ kind: "needed" }, "Marker needed"],
    [{ kind: "loserOf", round: "Quarter-finals" }, "Marker: loser of the later quarter-final"],
    [{ kind: "loserOf", round: "Last 16" }, "Marker: loser of the later last 16 match"],
    [null, null],
    [undefined, null],
  ] as const)("says %j as %j", (marker, text) => {
    expect(markerText(marker)).toBe(text);
  });
});

describe("markerDue (D46)", () => {
  it("is who marks a match until it starts", () => {
    const tournament = show({ results: groupResults(), schedule: { 0: { state: "waiting", board: 1 }, 1: live(2) } });
    expect(markerDue(match(tournament, 0))).toMatch(/^Marker: /);
    expect(markerDue(match(tournament, 1))).toBeNull();
    expect(markerDue(match(tournament, 2))).toBe("Marker: loser of the later semi-final");
    // Played, though its marker is still known.
    expect(markerDue({ ...match(tournament, 0), state: "played", schedule: null })).toBeNull();
    expect(markerDue(match(knockoutAlone(), 0))).toBeNull();
  });
});

describe("matchLock (D24)", () => {
  const lock = (tournament: Tournament, index: number) => matchLock(tournament, match(tournament, index));

  it("locks a group match being played, and every one once the knockout starts", () => {
    const early = show({ schedule: { 3: live(1) } });
    expect([3, 4].map((index) => lock(early, index))).toEqual(["live", null]);
    expect(lock(show({ results: groupResults() }), 3)).toBeNull();
    expect(lock(show({ results: groupResults(), schedule: { 1: live(1) } }), 3)).toBe("knockoutStarted");
    expect(lock(show({ results: groupResults([TOP, null, null]) }), 3)).toBe("knockoutStarted");
  });

  it("locks a knockout match as any bracket does", () => {
    const tournament = show({ results: groupResults([TOP, TOP, null]), schedule: { 2: live(1) } });
    expect([0, 2].map((index) => lock(tournament, index))).toEqual(["nextLive", "live"]);
  });
});

describe("movesFor (D18, D19, D34)", () => {
  const moves = (tournament: Tournament, index: number) =>
    movesFor(tournament, match(tournament, index)).map(({ board, waiting, swaps }: { board: number; waiting: BracketMatch | null; swaps: boolean }) => [board, waiting?.index ?? null, swaps]);

  it("offers a group match its own board while its group plays, ahead of the one waiting there", () => {
    const tournament = show();
    expect(moves(tournament, 5)).toEqual([[1, 3, false]]);
    // It's there already.
    expect(moves(tournament, 3)).toEqual([]);
    expect(moves(show({ schedule: { 3: live(1) } }), 5)).toEqual([]);
    // Group 2's only match left is held: its board has nothing on it, but it hasn't finished.
    const held = show({ results: none().fill(TOP, 9).with(14, null), schedule: { 14: { state: "held" } } });
    expect(moves(held, 4)).toEqual([[1, 3, false]]);
  });

  it("offers a free board whose group has finished, unless a player is on another", () => {
    const slow = show({ results: none().fill(TOP, 9), schedule: { 3: live(1) } });
    // Ann v Dan can; Ann v Bob can't, as Bob is playing, nor Cat v Dan.
    expect([4, 5, 6].map((index) => moves(slow, index))).toEqual([[[2, null, false]], [], []]);
    // The one waiting can go too.
    expect(moves(show({ results: none().fill(TOP, 9) }), 3)).toEqual([[2, null, false]]);
    // Held matches keep nobody.
    expect(moves(show({ results: none().fill(TOP, 9), schedule: { 3: { state: "held" }, 4: live(1) } }), 3)).toEqual([[2, null, false]]);
    expect(moves(show({ results: none().fill(TOP, 9), schedule: { 3: live(1), 5: { state: "held" } } }), 4)).toEqual([[2, null, false]]);
    // Not in place of one that's waiting there.
    const taken = show({ results: none().fill(TOP, 9), schedule: { 3: { state: "held" }, 4: { state: "waiting", board: 2 } } });
    expect(moves(taken, 3)).toEqual([[1, null, false]]);
    // Taken by one moved there already.
    expect(moves(show({ results: none().fill(TOP, 9), schedule: { 3: live(1), 4: { state: "waiting", board: 2 } } }), 4)).toEqual([]);
  });

  it("offers one that was moved its own board again, and a spare board with no group", () => {
    const moved = show({ results: none().fill(TOP, 9), schedule: { 3: { state: "waiting", board: 1 }, 4: { state: "waiting", board: 2 } } });
    expect(moves(moved, 4)).toEqual([[1, 3, false]]);
    const scoring = { startingScore: 501, boardCount: 3, liveViewing: true as const };
    expect(moves(show({ results: groupResults().with(8, null), scoring }), 8)).toEqual([[2, null, false], [3, null, false]]);
  });

  it("offers a knockout match any board, swapping if it's on one", () => {
    const tournament = show({ results: groupResults() });
    expect(moves(tournament, 0)).toEqual([[2, 1, true]]);
    const held = show({ results: groupResults(), schedule: { 0: { state: "held" }, 1: { state: "waiting", board: 2 } } });
    expect(moves(held, 0)).toEqual([[1, null, false], [2, 1, false]]);
    const queued = show({ results: groupResults(), scoring: { startingScore: 501, boardCount: 1, liveViewing: true } });
    expect(moves(queued, 1)).toEqual([[1, 0, false]]);
  });
});

describe("bullTies (D35, D37)", () => {
  it("has each tie that needs nearest the bull, and each it has decided, best first", () => {
    const seats = (...args: Parameters<typeof show>) => bullTies(show(...args)).map(({ group, name, players, isDecided }) => [group, name, players.map((player) => player.name).join(), isDecided]);
    expect(seats()).toEqual([]);
    expect(seats({ results: circle() })).toEqual([[1, "Group 1", "Ann,Bob,Cat", false]]);
    const both = circle().with(13, BOTTOM);
    expect(seats({ results: both }, { bulls: [[6, 4, 5]] })).toEqual([[1, "Group 1", "Ann,Bob,Cat", false], [2, "Group 2", "Gus,Eve,Fay", true]]);
    expect(bullTies(show({ results: circle() }))[0]!.players[0]).toEqual({ seat: 0, name: "Ann" });
  });

  it("has none once the knockout has started, or without groups", () => {
    const started = { results: circle(), schedule: { 0: live(1) } };
    expect(bullTies(show(started, { bulls: [[2, 0, 1]] }))).toEqual([]);
    expect(bullTies(show({ results: circle().with(0, TOP) }, { bulls: [[2, 0, 1]] }))).toEqual([]);
    expect(bullTies(knockoutAlone())).toEqual([]);
  });

  it("is told from others by its players, in any order", () => {
    const key = (...seats: number[]) => tieKey({ players: seats.map((seat) => ({ seat, name: "" })) });
    expect(key(10, 2, 1)).toBe("1,2,10");
    expect(key(2, 1, 10)).toBe(key(10, 2, 1));
  });
});

describe("removablePlayers (D15)", () => {
  const names = (tournament: Tournament, group: number) => removablePlayers(tournament, group).map(({ name, isPlaying }) => (isPlaying ? `${name}, playing` : name));

  it("has everyone in the group, saying who's in a live match", () => {
    const tournament = show({ schedule: { 3: live(1), 9: { state: "waiting", board: 2 } } });
    expect(names(tournament, 1).toSorted()).toEqual(["Ann", "Bob, playing", "Cat, playing", "Dan"]);
    expect(names(tournament, 2).toSorted()).toEqual(["Eve", "Fay", "Gus", "Hal"]);
    expect(removablePlayers(tournament, 2)[0]).toEqual({ seat: 4, name: "Eve", isPlaying: false });
  });

  it("has nobody when only as many are left as go through, or once the knockout has started", () => {
    expect(names(show({}, { removed: [3] }), 1)).toEqual(["Ann", "Bob", "Cat"]);
    expect(names(show({}, { removed: [2, 3] }), 1)).toEqual([]);
    expect(names(show({ results: groupResults() }), 1)).toHaveLength(4);
    expect(names(show({ results: groupResults([TOP, null, null]) }), 1)).toEqual([]);
  });
});

describe("markerChoices (D42, D45)", () => {
  const choices = (tournament: Tournament, index: number) => markerChoices(tournament, match(tournament, index)).map(({ name, players }) => `${name}: ${players.map((player) => player.name).join()}`);

  it("has whoever isn't playing or marking on a board, the match's own group first", () => {
    // Bob v Cat marked by Ann, and Fay v Gus by Eve.
    const tournament = show({ schedule: { 3: live(1), 9: { state: "waiting", board: 2 } } });
    expect(choices(tournament, 3)).toEqual(["Group 1: Dan", "Group 2: Hal"]);
    expect(choices(tournament, 9)).toEqual(["Group 2: Hal", "Group 1: Dan"]);
    expect(markerChoices(tournament, match(tournament, 3))[0]!.players).toEqual([{ seat: 3, name: "Dan" }]);
    // Eve against Hal: neither can, whether or not it's on a board.
    expect(choices(tournament, 10)).toEqual(["Group 1: Dan"]);
  });

  it("isn't stopped by a match on hold, and has nobody removed", () => {
    const tournament = show({ results: none().fill(TOP, 9), schedule: { 3: { state: "held" }, 4: { state: "held" }, 5: { state: "held" }, 6: { state: "held" }, 7: { state: "held" }, 8: { state: "held" } } }, { removed: [7] });
    expect(choices(tournament, 3)).toEqual(["Group 1: Dan", "Group 2: Eve,Fay,Gus"]);
  });

  it("has someone for a match whose own marker was removed", () => {
    const tournament = show({ schedule: { 3: { state: "waiting", board: 1 } } }, { removed: [3] });
    expect(match(tournament, 5).marker).toBeNull();
    expect(choices(tournament, 5)).toEqual(["Group 2: Hal"]);
  });

  it("can be chosen for a match that hasn't ended, with groups only", () => {
    const tournament = show({ results: none().with(3, TOP) });
    expect(hasMarkerChoice(tournament, match(tournament, 3))).toBe(false);
    expect(hasMarkerChoice(tournament, match(tournament, 4))).toBe(true);
    expect(hasMarkerChoice(knockoutAlone(), match(knockoutAlone(), 0))).toBe(false);
  });
});
