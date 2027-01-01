import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/test/app";
import { groupsTournament } from "@/test/fake-groups";
import { registrant } from "@/test/fake-registrations";
import { type FakeTournament, fakeTournament, undrawnTournament } from "@/test/fake-tournaments";
import { api, resetFakes, router, toasts } from "@/test/fakes";

/* Players registering for a tournament, and withdrawing (spec: tournament-registration, D1-D6). The player is Alice. */

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule);

beforeEach(() => {
  resetFakes();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const click = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const dialog = () => screen.getByRole("alertdialog");
const inDialog = (name: string) => within(dialog()).getByRole("button", { name });
const yours = () => screen.queryByRole("region", { name: "Your registration" });
const names = (list: string) => within(screen.getByRole("list", { name: list })).getAllByRole("listitem").map((item) => item.textContent);
const sent = () => api.requests.filter(({ method }) => method !== "GET").map(({ method, body }) => [method, body]);
const mine = (state: "registered" | "confirmed" | "reserve") => ({ ...registrant("Alice", state), subject: "sub-alice" });

/** Bob's, of up to 4, with Ann confirmed and Cat and Dan registered: one place left. */
const cup = (change: Partial<FakeTournament> = {}) =>
  undrawnTournament({ players: ["Ann"], registrations: [registrant("Dan"), registrant("Cat")], isRegistrationOpen: true, maxPlayers: 4, ...change });

async function show(tournament: FakeTournament) {
  api.tournaments = [tournament];
  router.reset(`/tournament?id=${tournament.tournamentId}`);
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: tournament.name });
  return tournament;
}

describe("registering", () => {
  it("asks once, with the profile's name", async () => {
    await show(cup());
    expect(within(yours()!).getByText("3 of 4 places taken")).toBeInTheDocument();
    expect([names("Confirmed (1)"), names("Registered (2)")]).toEqual([["Ann"], ["Cat", "Dan"]]);
    await click("Register");
    expect(within(dialog()).getByText("Register as Alice?")).toBeInTheDocument();
    expect(within(dialog()).getByText("Any signed-in Dartsy player can see your name.")).toBeInTheDocument();
    await userEvent.click(inDialog("Register"));

    await waitFor(() => expect(within(yours()!).getByRole("status")).toHaveTextContent(/^You're registered as Alice/));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(sent()).toEqual([["POST", { name: "Alice" }]]);
    expect(names("Registered (3)")).toEqual(["Alice", "Cat", "Dan"]);
    expect(screen.queryByRole("button", { name: "Register" })).toBeNull();
  });

  it("can be under another name, for this tournament only, and cancelled", async () => {
    await show(cup());
    await click("Register");
    await userEvent.click(inDialog("Cancel"));
    expect(sent()).toEqual([]);
    await click("Register");
    await userEvent.click(inDialog("Edit Name"));
    const name = within(dialog()).getByRole("textbox", { name: "Your name" });
    expect(name).toHaveValue("Alice");
    expect(name).toHaveAccessibleDescription("For this tournament only. Your profile stays the same.");
    await userEvent.clear(name);
    expect(inDialog("Register")).toBeDisabled();
    await userEvent.type(name, "Ali B ");
    await userEvent.click(inDialog("Register"));
    await waitFor(() => expect(names("Registered (3)")).toContain("Ali B"));
    expect(api.user.name).toBe("Alice");
  });

  it("asks for another name at once if the profile's is taken", async () => {
    await show(cup({ players: ["alice"] }));
    await click("Register");
    expect(within(dialog()).getByRole("textbox", { name: "Your name" })).toHaveAccessibleDescription(
      "Someone in this tournament is already called Alice. Try adding an initial.",
    );
    expect(inDialog("Register")).toBeDisabled();
  });

  it("asks for a name if the profile has none", async () => {
    Object.assign(api.user, { name: null });
    await show(cup());
    await click("Register");
    expect(within(dialog()).getByRole("textbox", { name: "Your name" })).toHaveAccessibleDescription("Enter a name");
  });

  it("asks for another if only the server knows it's taken, as by a reserve", async () => {
    await show(cup({ players: ["Ann", "Bob"], registrations: [registrant("Dan"), registrant("Cat"), { ...registrant("Alice", "reserve"), subject: "sub-another-alice" }] }));
    await click("Join the Reserve List");
    expect(within(dialog()).getByText("Join the reserve list as Alice?")).toBeInTheDocument();
    expect(within(dialog()).getByText(/Once you have a place, any signed-in Dartsy player can see your name\.$/)).toBeInTheDocument();
    await userEvent.click(inDialog("Join"));
    const name = await within(dialog()).findByRole("textbox", { name: "Your name" });
    expect(name).toHaveAccessibleDescription(/^Someone in this tournament is already called Alice/);
    expect(toasts).toEqual([]);
    await userEvent.type(name, " B");
    await userEvent.click(inDialog("Join"));
    expect(await screen.findByText("You're on the reserve list, 2 of 2")).toBeInTheDocument();
    expect(screen.getByText(/^As Alice B\./)).toBeInTheDocument();
  });

  it("says a public tournament's names can be seen by anyone", async () => {
    await show({ ...groupsTournament({ players: ["Ann"], isRegistrationOpen: true }, { groups: [] }) });
    await click("Register");
    expect(within(dialog()).getByText("Any signed-in Dartsy player can see your name. After the draw, so can anyone with the link.")).toBeInTheDocument();
  });

  it("shows what has changed if it can't be done any more", async () => {
    const tournament = await show(cup());
    await click("Register");
    tournament.isRegistrationOpen = false;
    await userEvent.click(inDialog("Register"));
    await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Register You" })]));
    await waitFor(() => expect(yours()).toBeNull());
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("isn't undone by a refresh that started before it", async () => {
    await show(cup());
    await click("Register");
    const release = api.hold("GET", /^\/tournaments\/[^/]+$/);
    act(() => void window.dispatchEvent(new Event("focus")));
    await userEvent.click(inDialog("Register"));
    await screen.findByText("You're registered as Alice");
    release();
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.getByText("You're registered as Alice")).toBeInTheDocument();
  });
});

describe("when it can't be done", () => {
  it("says if the reserve list is full too", async () => {
    const reserves = Array.from({ length: 100 }, (_, i) => registrant(`R${i}`, "reserve"));
    await show(cup({ players: ["Ann", "Bob", "Kim", "Lee"], registrations: reserves }));
    expect(within(yours()!).getByText(/^The reserve list is full too\./)).toBeInTheDocument();
    expect(within(yours()!).queryByRole("button")).toBeNull();
  });

  it("isn't offered when closed, or once it's drawn", async () => {
    await show(cup({ isRegistrationOpen: false, registrations: [] }));
    expect(yours()).toBeNull();
    expect(names("Players (1)")).toEqual(["Ann"]);
    api.tournaments = [fakeTournament({ version: 2 })];
    act(() => void window.dispatchEvent(new Event("focus")));
    await screen.findByRole("region", { name: "Final" });
    expect(yours()).toBeNull();
  });

  it("says when each list is empty", async () => {
    await show(cup({ players: [], registrations: [] }));
    expect(screen.getByText("Nobody yet. Players are confirmed when they arrive.")).toBeInTheDocument();
    expect(screen.getByText("Nobody is waiting to be confirmed.")).toBeInTheDocument();
  });
});

describe("withdrawing", () => {
  it("asks first, then offers to register again", async () => {
    await show(cup({ registrations: [mine("registered")] }));
    await click("Withdraw");
    expect(within(dialog()).getByText("Withdraw from Friday Knockout?")).toBeInTheDocument();
    expect(within(dialog()).getByText("You can register again while there are places.")).toBeInTheDocument();
    await userEvent.click(inDialog("Cancel"));
    await click("Withdraw");
    await userEvent.click(inDialog("Withdraw"));
    expect(await screen.findByRole("button", { name: "Register" })).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(sent()).toEqual([["DELETE", undefined]]);
  });

  it("works from the reserve list", async () => {
    await show(cup({ maxPlayers: 4, players: ["Ann", "Bob", "Kim", "Lee"], registrations: [registrant("Zoe", "reserve"), mine("reserve")] }));
    expect(screen.getByText("You're on the reserve list, 2 of 2")).toBeInTheDocument();
    // Nobody else's name on it is shown.
    expect(screen.queryByText("Zoe")).toBeNull();
    await click("Withdraw");
    await userEvent.click(inDialog("Withdraw"));
    expect(await screen.findByRole("button", { name: "Join the Reserve List" })).toBeInTheDocument();
  });

  it("is for the director once confirmed, even if that has just happened", async () => {
    const tournament = await show(cup({ registrations: [mine("registered")] }));
    await click("Withdraw");
    Object.assign(tournament, { players: ["Ann", "Alice"], registrations: [mine("confirmed")] });
    await userEvent.click(inDialog("Withdraw"));
    expect(await screen.findByText("You're confirmed as Alice")).toBeInTheDocument();
    expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Withdraw" })]);
    expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
  });
});
