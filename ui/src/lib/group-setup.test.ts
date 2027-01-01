import { describe, expect, it } from "vitest";
import { advancingFor, groupCountsFor, MAX_GROUP_PLAYERS, MIN_GROUP_PLAYERS, playersToSplit, splitFor, splitText } from "@/lib/group-setup";
import * as service from "../../../tournament-service/src/group-setup";

const everyNumber = Array.from({ length: 60 }, (_, players) => players);
const both = (players: number) => splitFor(players, null)!;

describe("what fits", () => {
  it("is what tournament-service accepts, for every number of players", () => {
    expect([MIN_GROUP_PLAYERS, MAX_GROUP_PLAYERS]).toEqual([service.MIN_GROUP_PLAYERS, service.MAX_GROUP_PLAYERS]);
    for (const players of everyNumber) {
      const counts = service.groupCountsFor(players);
      expect(groupCountsFor(players), `${players} players`).toEqual(counts);
      for (const count of counts) expect(advancingFor(players, count), `${players} in ${count}`).toEqual(service.advancingFor(players, count));
    }
  });
});

describe("splitFor", () => {
  it("has a default for every number that fits, as the spec's table has it, and none for the rest", () => {
    for (const players of everyNumber) {
      const count = players < 8 || players > 48 ? null : players <= 12 ? 2 : players <= 24 ? 4 : 8;
      expect(splitFor(players, null), `${players} players`).toEqual(count && { groupCount: count, advancing: 2 });
    }
  });

  it("keeps what was chosen while it fits", () => {
    expect(splitFor(24, { groupCount: 8, advancing: 1 })).toEqual({ groupCount: 8, advancing: 1 });
    expect(splitFor(24, { groupCount: 4, advancing: 4 })).toEqual({ groupCount: 4, advancing: 4 });
  });

  it("moves only what doesn't fit to the default", () => {
    // 4 can't go through from groups of 4, nor from 8 groups; and 23 can't be in 8 groups.
    expect(splitFor(19, { groupCount: 4, advancing: 4 })).toEqual({ groupCount: 4, advancing: 2 });
    expect(splitFor(24, { groupCount: 8, advancing: 4 })).toEqual({ groupCount: 8, advancing: 2 });
    expect(splitFor(23, { groupCount: 8, advancing: 1 })).toEqual({ groupCount: 4, advancing: 1 });
    expect(splitFor(7, { groupCount: 2, advancing: 2 })).toBeNull();
  });
});

it("works the groups out from those confirmed, once there are enough for any, as tournament-service does", () => {
  expect([playersToSplit(7, 24), playersToSplit(8, 24), playersToSplit(0, 12)]).toEqual([24, 8, 12]);
  for (let confirmed = 0; confirmed <= 24; confirmed++) {
    const plan = service.planFor(confirmed, { maxPlayers: 24, groupCount: 8, advancing: 1, bestOf: 3 });
    const chosen = splitFor(playersToSplit(confirmed, 24), { groupCount: 8, advancing: 1 })!;
    expect(plan.groupCount, `${confirmed} confirmed`).toBe(chosen.groupCount);
  }
});

describe("splitText", () => {
  it.each([
    [19, both(19), "19 players: 3 groups of 5 and 1 of 4. 4 boards, up to 10 matches on each. The top 2 in each group go through to the quarter-finals."],
    [24, both(24), "24 players: 4 groups of 6. 4 boards, 15 matches on each. The top 2 in each group go through to the quarter-finals."],
    [17, { groupCount: 4, advancing: 1 }, "17 players: 1 group of 5 and 3 of 4. 4 boards, up to 10 matches on each. The winner of each group goes through to the semi-finals."],
    [48, both(48), "48 players: 8 groups of 6. 8 boards, 15 matches on each. The top 2 in each group go through to the last 16."],
  ])("says how %d are split", (players, split, text) => {
    expect(splitText(players, split)).toBe(text);
  });
});
