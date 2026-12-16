import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TournamentList, { VenueTournaments } from "@/components/tournament-list";
import TournamentMenu from "@/components/tournament-menu";
import { api, fakeTournament, resetFakes } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);

beforeEach(() => {
  resetFakes();
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = (day: number) => `2026-12-${String(day).padStart(2, "0")}T19:00:00.000Z`;

/** Tournament n, on day n, at a venue. */
const tournament = (n: number, venueName: string, change: Parameters<typeof fakeTournament>[0] = {}) =>
  fakeTournament({ tournamentId: id(n), name: `Cup ${n}`, venueName, createdAt: at(n), ...change });

function renderList() {
  const props = { onOpenTournament: vi.fn(), onOpenVenue: vi.fn(), onBack: vi.fn() };
  render(<TournamentList {...props} />);
  return props;
}

const groups = () =>
  screen
    .queryAllByRole("region")
    .filter((region) => region.getAttribute("aria-label") !== "Venues found")
    .map((region) => [
      region.getAttribute("aria-label"),
      within(region).getAllByRole("listitem").map((item) => within(item).getByRole("button").firstChild!.textContent),
    ]);

const rows = () => screen.getAllByRole("listitem").map((item) => item.textContent);

describe("TournamentMenu", () => {
  it("offers View and Create, and Back", async () => {
    const props = { onView: vi.fn(), onCreate: vi.fn(), onBack: vi.fn() };
    render(<TournamentMenu {...props} />);

    for (const name of ["View Tournaments", "Create Tournament", "Back"]) {
      await userEvent.click(screen.getByRole("button", { name }));
    }

    expect([props.onView, props.onCreate, props.onBack].map((fn) => fn.mock.calls.length)).toEqual([1, 1, 1]);
    expect(screen.getByRole("heading", { name: "Tournament Play" })).toBeInTheDocument();
  });
});

describe("TournamentList", () => {
  it("groups the tournaments by venue, newest first, with each venue's count", async () => {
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

  it("shows each tournament's date, players, and Live or its champion", async () => {
    const won = [{ top: 2, bottom: 0 }, { top: 2, bottom: 0 }, { top: 0, bottom: 2 }];
    api.tournaments = [tournament(1, "The Crown", { results: won }), tournament(2, "The Crown")];

    renderList();

    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]).toMatch(/^Cup 2Live.*2 Dec, 2026 · 4 players$/);
    expect(rows()[1]).toMatch(/^Cup 1Won by Cat.*1 Dec, 2026 · 4 players$/);
  });

  it("opens a tournament, and a venue from its heading", async () => {
    api.tournaments = [tournament(1, "The Crown")];
    const { onOpenTournament, onOpenVenue } = renderList();

    await userEvent.click(await screen.findByRole("button", { name: /^Cup 1/ }));
    await userEvent.click(screen.getByRole("button", { name: /^The Crown/ }));

    expect(onOpenTournament).toHaveBeenCalledWith(id(1));
    expect(onOpenVenue).toHaveBeenCalledWith({ venueKey: "the-crown", venueName: "The Crown" });
  });

  it("says when there are no tournaments yet", async () => {
    renderList();

    expect(await screen.findByText(/No tournaments yet/)).toBeInTheDocument();
  });

  it("loads more, 30 at a time, and says when more couldn't be loaded", async () => {
    api.tournamentPageSize = 2;
    api.tournaments = [1, 2, 3, 4, 5].map((n) => tournament(n, "The Crown"));
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(2));

    api.fail("GET", /^\/tournaments\?cursor=2$/, 500);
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
    api.fail("GET", /^\/tournaments$/, "network");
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

  describe("search", () => {
    beforeEach(() => {
      api.tournaments = [
        tournament(1, "The Crown", { name: "Winter Open" }),
        tournament(2, "Crown Inn", { name: "Summer Cup" }),
        tournament(3, "The Plough", { name: "Crown Jewels" }),
      ];
    });

    const search = (text: string) => userEvent.type(screen.getByRole("searchbox", { name: "Search venues or tournaments" }), text);

    it("finds venues and tournaments by name, once typing pauses", async () => {
      const { onOpenVenue } = renderList();
      await waitFor(() => expect(rows()).toHaveLength(3));

      await search("crown");

      const venues = await screen.findByRole("region", { name: "Venues found" });
      expect(within(venues).getAllByRole("button").map((button) => button.textContent)).toEqual([
        "Crown Inn1 tournament",
        "The Crown1 tournament",
      ]);
      await waitFor(() => expect(groups()).toEqual([["The Plough", ["Crown Jewels"]]]));
      expect(api.requests.at(-1)!.path).toBe("/tournaments?q=crown");

      await userEvent.click(within(venues).getByRole("button", { name: /^Crown Inn/ }));
      expect(onOpenVenue).toHaveBeenCalledWith({ venueKey: "crown-inn", venueName: "Crown Inn" });
    });

    it("waits for 2 characters, and lists every tournament again when cleared", async () => {
      renderList();
      await waitFor(() => expect(rows()).toHaveLength(3));

      await search("c");
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(api.requests.some((request) => request.path.includes("q="))).toBe(false);

      await search("{Backspace}zz");
      expect(await screen.findByText("No tournaments with that name.")).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Venues found" })).toBeNull();

      await userEvent.clear(screen.getByRole("searchbox"));
      await waitFor(() => expect(rows()).toHaveLength(3));
    });
  });
});

describe("VenueTournaments", () => {
  it("lists a venue's tournaments, newest first, and goes back", async () => {
    api.tournaments = [tournament(1, "The Crown"), tournament(2, "The Plough"), tournament(3, "The Crown")];
    const props = { onOpenTournament: vi.fn(), onBack: vi.fn() };
    render(<VenueTournaments venue={{ venueKey: "the-crown", venueName: "The Crown" }} {...props} />);

    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(rows().map((row) => row!.slice(0, 5))).toEqual(["Cup 3", "Cup 1"]);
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
