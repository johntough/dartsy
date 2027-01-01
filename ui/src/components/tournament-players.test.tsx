import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/test/app";
import { groupsTournament } from "@/test/fake-groups";
import { type FakeRegistration, registrant } from "@/test/fake-registrations";
import { type FakeTournament, fakeTournament, undrawnTournament } from "@/test/fake-tournaments";
import { api, resetFakes, router, toasts } from "@/test/fakes";

/* Who's in a tournament before its draw, for those who run it (spec: tournament-registration, D16-D21). */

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

const MINE = { creatorSubject: "sub-alice", creatorName: "Alice" };
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => userEvent.click(button(name));
const names = (list: string) => {
  const found = screen.queryByRole("list", { name: list });
  return found === null ? [] : within(found).getAllByRole("listitem").map((item) => item.querySelector(".wrap-anywhere")!.textContent);
};
const box = (name: string) => screen.getByRole("checkbox", { name });
const nameBox = () => screen.getByRole("textbox", { name: "Player name" });
const dialog = () => screen.getByRole("alertdialog");
const sent = () => api.requests.filter(({ method }) => method !== "GET").map(({ method, path, body }) => [method, path.replace(/^\/tournaments\/[^/]+/, ""), body]);

async function show(cup: FakeTournament) {
  api.tournaments = [cup];
  router.reset(`/tournament/players?id=${cup.tournamentId}`);
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: "Players" });
  await waitFor(() => expect(screen.queryByRole("status", { name: "Loading the players" })).toBeNull());
  return cup;
}

/** Alice's, of up to 6: Ann added by hand, Bob confirmed, Eve, cat and Dan registered, and two reserves. */
const cup = (change: Partial<FakeTournament> = {}) => {
  const registrations: FakeRegistration[] = [registrant("Bob", "confirmed"), registrant("Eve"), registrant("cat"), registrant("Dan"), registrant("Zoe", "reserve"), registrant("Yan", "reserve")];
  return undrawnTournament({ ...MINE, players: ["Bob", "Ann"], registrations, isRegistrationOpen: true, maxPlayers: 5, ...change });
};

describe("reaching it", () => {
  it("is from Manage Tournament, and goes back there", async () => {
    const { tournamentId } = await show(cup());
    act(() => router.reset(`/tournament?id=${tournamentId}`));
    await userEvent.click(await screen.findByRole("button", { name: "Players" }));
    expect(router.location).toBe(`/tournament/players?id=${tournamentId}`);
    await userEvent.click((await screen.findAllByRole("button", { name: "Back to the Tournament" }))[0]!);
    expect(router.location).toBe(`/tournament?id=${tournamentId}`);
  });

  it("isn't for anyone else", async () => {
    await show(cup({ creatorSubject: "sub-bob" }));
    expect(screen.getByText("Only a tournament's administrators can change its players.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("says so once the draw has been made", async () => {
    await show(fakeTournament(MINE));
    expect(screen.getByText("The draw has been made, so players can't be changed here.")).toBeInTheDocument();
  });

  it("can be tried again if it can't be loaded", async () => {
    api.fail("GET", /^\/tournaments\/[^/]+$/, 500);
    await show(cup());
    await click("Try again");
    expect(await screen.findByText("5 of 5 places taken")).toBeInTheDocument();
  });
});

describe("the lists", () => {
  it("are registered and confirmed from A to Z, and the reserves in turn", async () => {
    await show(cup());
    expect(screen.getByText("Friday Knockout")).toBeInTheDocument();
    expect(screen.getByText("5 of 5 places taken")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["Registered (3)", "Confirmed (2)", "Reserves (2)"]);
    expect([names("Registered"), names("Confirmed"), names("Reserves")]).toEqual([["cat", "Dan", "Eve"], ["Ann", "Bob"], ["Zoe", "Yan"]]);
  });

  it("are only Confirmed while players can't register", async () => {
    await show(undrawnTournament({ ...MINE, players: [] }));
    expect(screen.getByText("0 of 32 places taken")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["Confirmed (0)"]);
    expect(screen.getByText("Nobody yet. The draw is made from the players here.")).toBeInTheDocument();
  });

  it("say so when nobody is waiting to be confirmed", async () => {
    await show(cup({ registrations: [] }));
    expect(screen.getByText("Nobody is waiting to be confirmed.")).toBeInTheDocument();
  });

  it("are loaded again when the page is come back to", async () => {
    const tournament = await show(cup());
    await userEvent.click(box("Eve"));
    tournament.registrations = tournament.registrations!.filter(({ name }) => name !== "Eve");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(names("Registered")).toEqual(["cat", "Dan"]));
    expect(button("Confirm Registrations")).toBeDisabled();
  });
});

describe("whether players can register", () => {
  it("is changed at any time, and keeps those who have", async () => {
    const tournament = await show(cup());
    const open = () => screen.getByRole("switch", { name: "Players can register" });
    expect(open()).toBeChecked();
    await userEvent.click(open());
    await waitFor(() => expect(open()).not.toBeChecked());
    expect(open()).toHaveAccessibleDescription("Only those running the tournament can add players. Anyone registered already stays.");
    expect(sent()).toEqual([["PUT", "/registration-settings", { isOpen: false, maxPlayers: 5 }]]);
    expect([tournament.isRegistrationOpen, names("Registered")]).toEqual([false, ["cat", "Dan", "Eve"]]);
  });
});

describe("confirming", () => {
  it("is for those selected, one or several", async () => {
    await show(cup());
    expect(button("Confirm Registrations")).toBeDisabled();
    await userEvent.click(box("cat"));
    expect(button("Confirm 1 Registration")).toBeEnabled();
    expect(box("Select all")).toBePartiallyChecked();
    await userEvent.click(box("Eve"));
    await userEvent.click(box("Dan"));
    expect(box("Select all")).toBeChecked();
    await userEvent.click(box("Dan"));
    await click("Confirm 2 Registrations");

    await waitFor(() => expect(names("Confirmed")).toEqual(["Ann", "Bob", "cat", "Eve"]));
    expect(sent()).toEqual([["POST", "/registrations/confirm", { registrationIds: ["r-cat", "r-eve"] }]]);
    expect(names("Registered")).toEqual(["Dan"]);
    expect(box("Dan")).not.toBeChecked();
    expect(toasts).toEqual([]);
  });

  it("is for everyone with Select all, which also clears", async () => {
    await show(cup());
    await userEvent.click(box("Select all"));
    await userEvent.click(box("Select all"));
    expect(button("Confirm Registrations")).toBeDisabled();
    await userEvent.click(box("Select all"));
    await click("Confirm 3 Registrations");
    await waitFor(() => expect(names("Confirmed")).toHaveLength(5));
    expect(screen.getByText("Nobody is waiting to be confirmed.")).toBeInTheDocument();
    expect(screen.getByText("That's the maximum of 5. To add more, raise it in Edit, on the tournament's page.")).toBeInTheDocument();
    expect(button("Confirm Zoe")).toBeDisabled();
  });

  it("says by how many it's over the maximum", async () => {
    await show(cup({ players: ["Bob", "Ann", "Kim", "Lee"] }));
    await userEvent.click(box("Select all"));
    expect(screen.getByText(/^That's 2 too many for a maximum of 5\. Select fewer, or raise the maximum in Edit/)).toBeInTheDocument();
    expect(button("Confirm 3 Registrations")).toBeDisabled();
  });

  it("says who had withdrawn, and confirms the rest", async () => {
    const tournament = await show(cup());
    await userEvent.click(box("Select all"));
    tournament.registrations = tournament.registrations!.filter(({ name }) => name !== "cat" && name !== "Eve");
    await click("Confirm 3 Registrations");
    await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Not Everyone Was Confirmed", description: "cat and Eve had withdrawn." })]));
    expect(names("Confirmed")).toEqual(["Ann", "Bob", "Dan"]);
  });

  it("takes a reserve ahead of their turn, and someone registered who hasn't come", async () => {
    await show(cup());
    await click("Confirm Yan");
    await waitFor(() => expect(names("Confirmed")).toEqual(["Ann", "Bob", "Yan"]));
    expect(screen.getByText("6 of 5 places taken")).toBeInTheDocument();
    expect([names("Registered"), names("Reserves")]).toEqual([["cat", "Dan", "Eve"], ["Zoe"]]);
  });

  it("can be undone for someone who registered, and not for someone added by hand", async () => {
    await show(cup());
    expect(screen.queryByRole("button", { name: "Move back Ann, to registered" })).toBeNull();
    await click("Move back Bob, to registered");
    await waitFor(() => expect(names("Registered")).toEqual(["Bob", "cat", "Dan", "Eve"]));
    expect(sent()).toEqual([["POST", "/registrations/r-bob/unconfirm", undefined]]);
  });

  it("loads the lists again if it fails, as they may have changed", async () => {
    const tournament = await show(cup());
    await userEvent.click(box("Eve"));
    tournament.maxPlayers = 2;
    await click("Confirm 1 Registration");
    await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Confirm the Player" })]));
    expect(await screen.findByText("5 of 2 places taken")).toBeInTheDocument();
  });
});

describe("adding by hand", () => {
  it("confirms them straight away, one at a time, keeping the keyboard up", async () => {
    await show(undrawnTournament({ ...MINE, players: [] }));
    await userEvent.type(nameBox(), "Ann{Enter}Bob{Enter}");
    await waitFor(() => expect(names("Confirmed")).toEqual(["Ann", "Bob"]));
    expect(nameBox()).toHaveFocus();
    expect(nameBox()).toHaveValue("");
    expect(sent()).toEqual([["POST", "/players", { names: ["Ann"] }], ["POST", "/players", { names: ["Bob"] }]]);
  });

  it("takes a pasted list, and says why any were refused", async () => {
    await show(cup({ maxPlayers: 8, registrations: [registrant("Eve"), registrant("Zoe", "reserve")] }));
    act(() => nameBox().focus());
    await userEvent.paste("Kim\nann\nEve\nZoe\nLee");
    await waitFor(() => expect(names("Confirmed")).toEqual(["Ann", "Bob", "Kim", "Lee"]));
    expect(sent()).toEqual([["POST", "/players", { names: ["Kim", "Lee"] }]]);
    for (const problem of ["ann is already in the list", "Eve has registered: confirm them instead", "Zoe has registered: confirm them instead"]) expect(screen.getByText(problem)).toBeInTheDocument();
  });

  it("sends nothing if every name was refused", async () => {
    await show(cup());
    await userEvent.type(nameBox(), "ANN{Enter}");
    expect(screen.getByText("ANN is already in the list")).toBeInTheDocument();
    expect(nameBox()).toHaveValue("ANN");
    expect(sent()).toEqual([]);
  });

  it("puts the name back if it couldn't be saved, but not over the next one", async () => {
    const tournament = await show(undrawnTournament({ ...MINE, players: [] }));
    api.fail("POST", /players$/, 500);
    await userEvent.type(nameBox(), "Ann{Enter}");
    await waitFor(() => expect(nameBox()).toHaveValue("Ann"));
    expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Add the Players" })]);

    const release = api.hold("POST", /players$/);
    await userEvent.type(nameBox(), "{Enter}Bo");
    // Someone else adds them first.
    tournament.players!.push("Ann");
    release();
    await waitFor(() => expect(toasts).toHaveLength(2));
    expect(nameBox()).toHaveValue("Bo");
  });

  it("loads the lists again if someone else took the name first", async () => {
    const tournament = await show(cup({ maxPlayers: 9 }));
    tournament.players!.push("Kim");
    await userEvent.type(nameBox(), "Kim{Enter}");
    await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "This Tournament Was Updated Elsewhere" })]));
    expect(names("Confirmed")).toContain("Kim");
  });

  it.each([true, false])("says names will be public only if they will: %s", async (isPublic) => {
    await show(groupsTournament({ ...MINE, players: ["Ann"], isPublic }, { groups: [] }));
    expect(screen.queryAllByText(/^Players' names will be public/)).toHaveLength(isPublic ? 1 : 0);
    expect(screen.getByText(/^Check players are happy to be listed/)).toBeInTheDocument();
  });
});

describe("removing", () => {
  it("asks first, and gives the place to the first reserve", async () => {
    await show(cup());
    await click("Remove Eve");
    expect(within(dialog()).getByText("Remove Eve?")).toBeInTheDocument();
    expect(within(dialog()).getByText(/^Their place goes to Zoe, the first reserve\./)).toBeInTheDocument();
    await userEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    expect(sent()).toEqual([]);

    await click("Remove Eve");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(names("Registered")).toEqual(["cat", "Dan", "Zoe"]));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(names("Reserves")).toEqual(["Yan"]);
    expect(sent()).toEqual([["DELETE", "/registrations/r-eve", undefined]]);
  });

  it("is by name for someone added by hand, and works for a reserve", async () => {
    await show(cup());
    for (const name of ["Ann", "Yan"]) {
      await click(`Remove ${name}`);
      await userEvent.click(within(dialog()).getByRole("button", { name: "Remove" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    }
    expect(sent()).toEqual([["POST", "/players/remove", { name: "Ann" }], ["DELETE", "/registrations/r-yan", undefined]]);
    expect([names("Confirmed"), names("Registered")]).toEqual([["Bob"], ["cat", "Dan", "Eve", "Zoe"]]);
  });

  it("loads the lists again if they had gone already", async () => {
    const tournament = await show(cup());
    tournament.registrations = tournament.registrations!.filter(({ name }) => name !== "Eve");
    await click("Remove Eve");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(names("Registered")).toEqual(["cat", "Dan"]));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
