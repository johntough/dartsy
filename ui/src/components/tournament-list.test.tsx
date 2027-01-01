import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import TournamentList, { VenueTournaments } from "@/components/tournament-list";
import type { Phase } from "@/lib/tournament-time";
import { registrant } from "@/test/fake-registrations";
import { api, fakeTournament, FUTURE, resetFakes, undrawnTournament } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);

beforeEach(() => {
  resetFakes();
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = (day: number) => `2026-12-${String(day).padStart(2, "0")}T19:00:00.000Z`;

/** Tournament n, drawn, and started on day n, at a venue. */
const tournament = (n: number, venueName: string, change: Parameters<typeof fakeTournament>[0] = {}) =>
  fakeTournament({ tournamentId: id(n), name: `Cup ${n}`, venueName, startsAt: at(n), ...change });
/** As someone won it: Cat beat Ann in the final. */
const WON = [{ top: 2, bottom: 0 }, { top: 2, bottom: 0 }, { top: 0, bottom: 2 }];

function renderList(firstTab: Phase | null = null) {
  const props = { onOpenTournament: vi.fn(), onOpenVenue: vi.fn(), onCreate: vi.fn() };
  function List() {
    const [tab, setTab] = useState(firstTab);
    return <TournamentList tab={tab} onTab={setTab} {...props} />;
  }
  render(<List />);
  return props;
}

const chooseTab = (name: string) => userEvent.click(screen.getByRole("tab", { name }));
const currentTab = () => screen.getByRole("tab", { selected: true }).textContent;
const listsLoaded = () => api.requests.filter((request) => request.path.startsWith("/tournaments")).map((request) => request.path);

const groups = () =>
  screen
    .queryAllByRole("region")
    .filter((region) => region.getAttribute("aria-label") !== "Venues found")
    .map((region) => [
      region.getAttribute("aria-label"),
      within(region).getAllByRole("listitem").map((item) => within(item).getByRole("button").firstChild!.textContent),
    ]);

const rows = () => screen.getAllByRole("listitem").map((item) => item.textContent);

describe("TournamentList", () => {
  it("is the tab's first screen: Create beside the title, how to get a code, and no Back", async () => {
    const props = renderList();

    await userEvent.click(screen.getByRole("button", { name: "Create" }));

    expect(props.onCreate).toHaveBeenCalledOnce();
    expect(screen.getByRole("link", { name: "Ask for a code" })).toHaveAttribute("href", "mailto:info@dartsy.co.uk?subject=A%20code%20for%20Dartsy");
    expect(screen.getByRole("heading", { name: "Tournaments" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Back/ })).not.toBeInTheDocument();
  });

  it("groups the tournaments by venue, latest first, with each venue's count", async () => {
    api.tournaments = [tournament(1, "The Crown"), tournament(2, "The Plough"), tournament(3, "The Crown")];

    renderList();

    expect(screen.getByRole("status", { name: "Loading tournaments" })).toBeInTheDocument();
    await waitFor(() =>
      expect(groups()).toEqual([
        ["The Crown", ["Cup 3", "Cup 1"]],
        ["The Plough", ["Cup 2"]],
      ]),
    );
    expect(await screen.findByText("2 tournaments")).toBeInTheDocument();
    expect(screen.getByText("1 tournament")).toBeInTheDocument();
  });

  it("shows each tab's tournaments: their start, players, and Live, Upcoming or their champion", async () => {
    api.tournaments = [
      tournament(1, "The Crown", { results: WON }),
      tournament(2, "The Crown"),
      tournament(3, "The Crown", { startsAt: FUTURE }),
      undrawnTournament({ tournamentId: id(4), name: "Cup 4", startsAt: FUTURE, players: ["Ann", "Bob", "Cat", "Dan", "Eve"] }),
    ];

    renderList();
    await waitFor(() => expect(rows()).toEqual([expect.stringMatching(/^Cup 2Live.*2 Dec, 2026, \d\d:\d\d · 4 players$/)]));

    await chooseTab("Results");
    await waitFor(() => expect(rows()).toEqual([expect.stringMatching(/^Cup 1Won by Cat.*1 Dec, 2026, \d\d:\d\d · 4 players$/)]));

    await chooseTab("Upcoming");
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]).toMatch(/^Cup 3Upcoming.*2099.* · 4 players$/);
    expect(rows()[1]).toMatch(/^Cup 4Upcoming.*2099.* · 5 players$/);
  });

  it("marks those the player has registered for, asking only for Upcoming", async () => {
    const own = (state: "registered" | "confirmed" | "reserve") => [{ ...registrant("Alice", state), subject: "sub-alice" }];
    api.tournaments = [
      undrawnTournament({ tournamentId: id(1), name: "Cup 1", registrations: own("registered") }),
      undrawnTournament({ tournamentId: id(2), name: "Cup 2", players: ["Alice"], registrations: own("confirmed") }),
      undrawnTournament({ tournamentId: id(3), name: "Cup 3", registrations: own("reserve") }),
      undrawnTournament({ tournamentId: id(4), name: "Cup 4" }),
      tournament(5, "The Crown"),
    ];
    renderList("live");
    await waitFor(() => expect(rows()).toHaveLength(1));
    const asked = () => api.requests.filter(({ path }) => path === "/tournament-registrations").length;
    expect(asked()).toBe(0);
    await chooseTab("Upcoming");
    await waitFor(() => expect(rows().map((row) => row!.match(/^Cup \d(Registered|Confirmed|Reserve|Upcoming)/)![1])).toEqual(["Registered", "Confirmed", "Reserve", "Upcoming"]));
    expect(asked()).toBe(1);
  });

  it("shows the list as usual if those can't be loaded", async () => {
    api.fail("GET", /^\/tournament-registrations$/, 500);
    api.tournaments = [undrawnTournament({ tournamentId: id(1), name: "Cup 1" })];
    renderList("upcoming");
    await waitFor(() => expect(rows()).toEqual([expect.stringMatching(/^Cup 1Upcoming/)]));
  });

  it("opens a tournament, and a venue from its heading", async () => {
    api.tournaments = [tournament(1, "The Crown")];
    const { onOpenTournament, onOpenVenue } = renderList();

    await userEvent.click(await screen.findByRole("button", { name: /^Cup 1/ }));
    await userEvent.click(screen.getByRole("button", { name: /^The Crown/ }));

    expect(onOpenTournament).toHaveBeenCalledWith(id(1));
    expect(onOpenVenue).toHaveBeenCalledWith({ venueKey: "the-crown", venueName: "The Crown" });
  });

  describe("tabs", () => {
    it("opens on Live, and loads only the open tab", async () => {
      api.tournaments = [tournament(1, "The Crown"), tournament(2, "The Crown", { results: WON })];
      renderList();

      await waitFor(() => expect(rows()).toHaveLength(1));
      expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Live", "Upcoming", "Results"]);
      expect(currentTab()).toBe("Live");
      expect(listsLoaded()).toEqual(["/tournaments?tab=live"]);

      await chooseTab("Results");
      await waitFor(() => expect(rows()[0]).toMatch(/^Cup 2/));
      expect(listsLoaded()).toEqual(["/tournaments?tab=live", "/tournaments?tab=results"]);
    });

    it("opens on Upcoming when nothing is live, soonest first, and Live can still be chosen", async () => {
      api.tournaments = [2, 1].map((n) => undrawnTournament({ tournamentId: id(n), name: `Cup ${n}`, startsAt: `2099-12-0${n}T19:00:00.000Z` }));
      renderList();

      await waitFor(() => expect(rows().map((row) => row!.slice(0, 5))).toEqual(["Cup 1", "Cup 2"]));
      expect(currentTab()).toBe("Upcoming");

      await chooseTab("Live");
      expect(await screen.findByText("No tournaments are being played right now.")).toBeInTheDocument();
      expect(currentTab()).toBe("Live");
    });

    it("stays on a tab that was chosen, though it's empty", async () => {
      api.tournaments = [tournament(1, "The Crown")];
      renderList("results");

      expect(await screen.findByText("No finished tournaments yet.")).toBeInTheDocument();
      expect(listsLoaded()).toEqual(["/tournaments?tab=results"]);
    });

    it("says when there are no tournaments at all", async () => {
      renderList();

      expect(await screen.findByText(/^No upcoming tournaments/)).toBeInTheDocument();
    });

    it("stays on Live, to try again, when it can't be loaded", async () => {
      api.fail("GET", /tab=live/, 500);
      renderList();

      expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
      expect(currentTab()).toBe("Live");
    });
  });

  it("loads more, 30 at a time, and says when more couldn't be loaded", async () => {
    api.tournamentPageSize = 2;
    api.tournaments = [1, 2, 3, 4, 5].map((n) => tournament(n, "The Crown"));
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(2));

    api.fail("GET", /^\/tournaments\?tab=live&cursor=2$/, 500);
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("More tournaments couldn't be loaded.")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(screen.queryByText("More tournaments couldn't be loaded.")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(rows()).toHaveLength(5));
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });

  it("offers to try again when the list can't be loaded", async () => {
    api.tournaments = [tournament(1, "The Crown")];
    api.fail("GET", /^\/tournaments\?tab=live$/, "network");
    renderList();

    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));

    await waitFor(() => expect(rows()).toHaveLength(1));
  });

  it("still lists the tournaments when the venues can't be loaded, without their counts", async () => {
    api.tournaments = [tournament(1, "The Crown")];
    api.fail("GET", /^\/venues$/, 500);
    renderList();

    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(screen.queryByText("1 tournament")).toBeNull();
  });

  describe("venue search", () => {
    beforeEach(() => {
      api.tournaments = [
        tournament(1, "The Crown", { name: "Winter Open" }),
        tournament(2, "Crown Inn", { name: "Summer Cup" }),
        tournament(3, "The Plough", { name: "Crown Jewels" }),
      ];
    });

    const search = (text: string) => userEvent.type(screen.getByRole("searchbox", { name: "Search venues" }), text);
    const found = () =>
      within(screen.getByRole("region", { name: "Venues found" }))
        .queryAllByRole("button")
        .map((button) => button.textContent);

    it("finds every matching venue as it's typed, without asking match-engine, and opens one", async () => {
      const { onOpenVenue } = renderList();
      await waitFor(() => expect(rows()).toHaveLength(3));
      const requests = api.requests.length;

      await search("c");
      expect(found()).toEqual(["Crown Inn1 tournament", "The Crown1 tournament"]);
      await search("rown i");
      expect(found()).toEqual(["Crown Inn1 tournament"]);

      expect(api.requests).toHaveLength(requests);
      await userEvent.click(screen.getByRole("button", { name: /^Crown Inn/ }));
      expect(onOpenVenue).toHaveBeenCalledWith({ venueKey: "crown-inn", venueName: "Crown Inn" });
    });

    it("lists more than the create screen's 8 suggestions", async () => {
      api.tournaments = Array.from({ length: 10 }, (_, i) => tournament(i + 1, `Club ${i + 1}`));
      renderList();
      await waitFor(() => expect(rows()).toHaveLength(10));

      await search("club");

      expect(found()).toHaveLength(10);
    });

    it("doesn't search tournament names, and hides the list while searching", async () => {
      renderList();
      await waitFor(() => expect(rows()).toHaveLength(3));

      await search("jewels");

      expect(screen.getByText("No venues match.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Crown Jewels/ })).toBeNull();
    });

    it("shows the list again when cleared, without loading it again", async () => {
      renderList();
      await waitFor(() => expect(rows()).toHaveLength(3));
      await search("plough");
      const requests = api.requests.length;

      await userEvent.clear(screen.getByRole("searchbox"));

      expect(screen.queryByRole("region", { name: "Venues found" })).toBeNull();
      expect(screen.getByRole("button", { name: /^Crown Jewels/ })).toBeVisible();
      expect(api.requests).toHaveLength(requests);
    });

    it("says so when the venues couldn't be loaded", async () => {
      api.fail("GET", /^\/venues$/, 500);
      renderList();
      await waitFor(() => expect(rows()).toHaveLength(3));

      await search("crown");

      expect(screen.getByText("The venues couldn't be loaded.")).toBeInTheDocument();
    });
  });
});

describe("VenueTournaments", () => {
  it("lists a venue's tournaments of every kind, latest start first, and goes back", async () => {
    api.tournaments = [
      tournament(1, "The Crown", { results: WON }),
      tournament(2, "The Plough"),
      tournament(3, "The Crown"),
      undrawnTournament({ tournamentId: id(4), name: "Cup 4" }),
    ];
    const props = { onOpenTournament: vi.fn(), onBack: vi.fn() };
    render(<VenueTournaments venue={{ venueKey: "the-crown", venueName: "The Crown" }} {...props} />);

    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(rows().map((row) => row!.slice(0, 8))).toEqual(["Cup 4Upc", "Cup 3Liv", "Cup 1Won"]);
    expect(screen.getByRole("heading", { name: "The Crown" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /^Cup 1/ }));
    await userEvent.click(screen.getAllByRole("button", { name: "Back to Tournaments" })[1]!);
    expect(props.onOpenTournament).toHaveBeenCalledWith(id(1));
    expect(props.onBack).toHaveBeenCalledOnce();
  });

  it("says when a venue has no tournaments", async () => {
    render(<VenueTournaments venue={{ venueKey: "gone", venueName: "Gone" }} onOpenTournament={vi.fn()} onBack={vi.fn()} />);

    expect(await screen.findByText("No tournaments at this venue.")).toBeInTheDocument();
  });
});
