import { describe, expect, it } from "vitest";
import { isTask, START_LOCATIONS, TABS, tabHref, tabOf, visit } from "@/lib/tabs";

const tab = (id: string) => TABS.find((t) => t.id === id)!;

describe("tabs", () => {
  it("are Play, Practice, Tournaments, Leagues and Stats, each with a route of its own", () => {
    expect(TABS.map((t) => [t.label, t.root])).toEqual([
      ["Play", "/"],
      ["Practice", "/practice"],
      ["Tournaments", "/tournaments"],
      ["Leagues", "/leagues"],
      ["Stats", "/stats"],
    ]);
    expect(START_LOCATIONS).toEqual({ play: "/", practice: "/practice", tournaments: "/tournaments", leagues: "/leagues", stats: "/stats" });
  });

  it.each([
    ["/", "play"],
    ["/match", "play"],
    ["/new-match", "play"],
    ["/profile", "play"],
    ["/practice", "practice"],
    ["/tournaments", "tournaments"],
    ["/tournaments/venue", "tournaments"],
    ["/tournament", "tournaments"],
    ["/tournament/administrators", "tournaments"],
    ["/leagues", "leagues"],
    ["/leagues/eastwick", "leagues"],
    ["/leagues/eastwick/administrators", "leagues"],
    ["/stats", "stats"],
    ["/stats/lifetime", "stats"],
    ["/stats/matches", "stats"],
    ["/stats/round-the-board", "stats"],
    ["/stats/bobs-27", "stats"],
    ["/stats/121-finish", "stats"],
    ["/stats/cricket", "stats"],
    ["/statsx", "play"],
  ])("puts %s under %s", (pathname, id) => {
    expect(tabOf(pathname)).toBe(id);
  });

  it("knows the full-screen tasks", () => {
    expect(["/match", "/new-match", "/practice/round-the-board", "/practice/bobs-27", "/practice/121-finish", "/practice/cricket", "/tournaments/new", "/tournaments/join", "/leagues/new", "/leagues/join", "/leagues/season/new", "/leagues/season/fixtures", "/profile"].every(isTask)).toBe(true);
    expect(["/", "/practice", "/tournaments", "/tournament", "/leagues", "/leagues/eastwick", "/stats/matches", "/match/x"].some(isTask)).toBe(false);
  });

  describe("visit", () => {
    it("remembers where each tab was, query included", () => {
      const after = visit(visit(START_LOCATIONS, "/tournaments/venue?key=the-crown"), "/stats/matches");

      expect(after).toEqual({ ...START_LOCATIONS, tournaments: "/tournaments/venue?key=the-crown", stats: "/stats/matches" });
    });

    it("doesn't remember a task, so a tab never returns to one", () => {
      expect(visit(START_LOCATIONS, "/practice/round-the-board")).toBe(START_LOCATIONS);
      expect(visit(START_LOCATIONS, "/tournaments/new")).toBe(START_LOCATIONS);
    });

    it("keeps the same locations when nothing changes", () => {
      expect(visit(START_LOCATIONS, "/practice")).toBe(START_LOCATIONS);
    });
  });

  describe("tabHref", () => {
    const locations = { ...START_LOCATIONS, tournaments: "/tournaments/venue?key=x", stats: "/stats/matches" };

    it("goes back to where another tab was", () => {
      expect(tabHref(tab("tournaments"), "play", locations)).toBe("/tournaments/venue?key=x");
    });

    it("goes to the start of Stats from another tab, wherever Stats was", () => {
      expect(TABS.filter((t) => t.alwaysStarts).map((t) => t.id)).toEqual(["stats"]);
      expect(tabHref(tab("stats"), "play", locations)).toBe("/stats");
    });

    it("goes to the start of the tab already showing", () => {
      expect(tabHref(tab("tournaments"), "tournaments", locations)).toBe("/tournaments");
    });
  });
});
