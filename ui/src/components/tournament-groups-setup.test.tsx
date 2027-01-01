import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/test/app";
import { type FakeGroupStage, groupsTournament } from "@/test/fake-groups";
import type { FakeTournament } from "@/test/fake-tournaments";
import { api, resetFakes, router, toasts } from "@/test/fakes";

/* A tournament with groups between being created and drawn, for whoever runs it (spec: group-tournaments, D5, D6, D9). */

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule);

const EIGHT = ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"];
const DEVICE = { pairedAt: "2026-12-18T19:00:00.000Z", lastSeenAt: "2026-12-18T19:00:00.000Z" };
const PAIRED = { 1: DEVICE, 2: DEVICE };

beforeEach(() => {
  resetFakes();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

async function show(change: Partial<FakeTournament> = {}, stage: Partial<FakeGroupStage> = {}) {
  const cup = groupsTournament({ creatorSubject: "sub-alice", players: [...EIGHT], ...change }, { groups: [], ...stage });
  api.tournaments = [cup];
  router.reset(`/tournament?id=${cup.tournamentId}`);
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: "Friday Groups" });
  return cup;
}
const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const dialog = () => screen.getByRole("alertdialog");
const edited = () => api.requests.find(({ method, path }) => method === "PUT" && /^\/tournaments\/[^/]+$/.test(path))?.body;

describe("the draw", () => {
  it("waits until every board is paired, and says which aren't", async () => {
    await show({ paired: { 1: DEVICE } });
    expect(screen.getByRole("button", { name: "Make the Draw" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Make the Draw" })).toHaveAccessibleDescription("Pair every board before making the draw. Not paired yet: Board 2.");
  });

  it("waits for 8 players to be confirmed, and for no more boards than they need", async () => {
    await show({ players: EIGHT.slice(0, 7), paired: PAIRED, scoring: { startingScore: 501, boardCount: 4, liveViewing: true } }, { maxPlayers: 24 });
    // 7 of 24 so far, so it's still 4 groups.
    expect(screen.getByRole("button", { name: "Make the Draw" })).toHaveAccessibleDescription(
      "The draw needs at least 8 confirmed players. You have 7. Pair every board before making the draw. Not paired yet: Board 3, Board 4.",
    );
    await click("Players");
    await userEvent.type(await screen.findByRole("textbox", { name: "Player name" }), "Hal{Enter}");
    await screen.findByText("Hal");
    await userEvent.click(screen.getAllByRole("button", { name: "Back to the Tournament" })[0]!);
    expect(await screen.findByRole("button", { name: "Make the Draw" })).toBeEnabled();
  });

  it("says it can't be undone, then shows the groups", async () => {
    await show({ paired: PAIRED });
    expect(screen.queryByText(/^Pair every board/)).toBeNull();
    await click("Make the Draw");
    expect(within(dialog()).getByText(/^8 players will be drawn at random into 2 groups, and the top 2 in each go through\. Make it once everyone has arrived: it can't be undone/)).toBeInTheDocument();
    await userEvent.click(within(dialog()).getByRole("button", { name: "Make the Draw" }));
    expect(await screen.findByRole("table", { name: "Group 2" })).toBeInTheDocument();
    expect(toasts).toEqual([]);
  });
});

it("has a board for each group, and says what the knockout's format is", async () => {
  await show();
  expect(screen.getByRole("button", { name: "One board more" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "One board fewer" })).toBeDisabled();
  expect(screen.getByText("One for each group, until every group match has been played.")).toBeInTheDocument();
  expect(screen.getByText(/^Knockout: best of \d$/)).toBeInTheDocument();
});

describe("editing", () => {
  it("changes nothing that isn't touched", async () => {
    const format = { kind: "byRound", earlierRounds: 1, quarterFinal: 3, semiFinal: 5, final: 7 } as const;
    await show({ format });
    await click("Edit");
    expect(within(dialog()).getByText(/^The date, time, maximum, groups and format can be changed until the draw is made\./)).toBeInTheDocument();
    await click("Save Changes");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(edited()).toEqual({
      startsAt: expect.any(String),
      format,
      groupStage: { maxPlayers: 24, groupCount: 2, advancing: 2, bestOf: 3, startingScore: 501 },
      expectedVersion: 1,
    });
  });

  it("changes the groups and the format", async () => {
    const cup = await show();
    await click("Edit");
    for (const name of ["Maximum players", "Group matches: best of", "Knockout matches: best of"]) {
      act(() => within(dialog()).getByRole("slider", { name }).focus());
      await userEvent.keyboard("{ArrowLeft}");
    }
    await userEvent.click(within(dialog()).getByRole("tab", { name: "801" }));
    await click("Save Changes");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(cup).toMatchObject({ groupStage: { maxPlayers: 23, bestOf: 1 }, scoring: { startingScore: 801, boardCount: 2 } });
    expect(await screen.findByText("2 groups: best of 1, top 2 through to the knockout")).toBeInTheDocument();
  });

  it("works the groups out from the maximum until 8 are confirmed, and says so", async () => {
    const cup = await show({ players: ["Ann"] }, { groupCount: 4 });
    await click("Edit");
    expect(within(dialog()).getByText(/^24 players: 4 groups of 6\./)).toBeInTheDocument();
    expect(within(dialog()).getByText(/^That's if it's full\. Once 8 players are confirmed/)).toBeInTheDocument();
    act(() => within(dialog()).getByRole("slider", { name: "Maximum players" }).focus());
    await userEvent.keyboard("{Home}");
    expect(within(dialog()).getByText("What you chose before doesn't fit 8 players, so the groups have changed.")).toBeInTheDocument();
    await click("Save Changes");
    await waitFor(() => expect(cup.groupStage).toMatchObject({ maxPlayers: 8, groupCount: 2 }));
  });

  it("can't take the maximum below the places taken", async () => {
    await show({ players: [...EIGHT, "Ivy", "Jon"] });
    await click("Edit");
    act(() => within(dialog()).getByRole("slider", { name: "Maximum players" }).focus());
    await userEvent.keyboard("{Home}");
    expect(within(dialog()).getByRole("slider", { name: "Maximum players" })).toHaveAttribute("aria-valuenow", "10");
    expect(within(dialog()).queryByText(/^That's if it's full/)).toBeNull();
  });
});
