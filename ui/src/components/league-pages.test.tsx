import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RETURN_TO_KEY } from "@/lib/return-to";
import { App } from "@/test/app";
import { amplifyAuthModule, api, draftSeason, fakeLeague, INVITATION_CODE, resetFakes, router, session, toasts } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/components/amplify-provider", () => ({ default: ({ children }: { children: React.ReactNode }) => children }));

const DAY_MS = 24 * 60 * 60 * 1000;
const invitation = (days = 7) => ({
  invitationId: `i${days}`,
  code: INVITATION_CODE,
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + days * DAY_MS).toISOString(),
});
const MORGAN = { adminId: "a2", subject: "sub-morgan", name: "Morgan" };
const live = () => draftSeason([["2026-10-05", "Anchor", "Bell"]], { status: "live" });

beforeEach(() => {
  resetFakes();
  sessionStorage.clear();
  window.location.hash = "";
  api.leagues = [fakeLeague({ seasons: [live()] })];
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => userEvent.click(button(name));
const signInAs = (idpSubject: string) => (api.user = { ...api.user, idpSubject });
function openAt(path: string) {
  router.reset(path);
  render(<App />);
}

describe("the Leagues tab", () => {
  const names = () => within(screen.getByRole("list", { name: "Leagues" })).getAllByRole("button").map((row) => row.textContent);

  it("lists active, finished and the player's own leagues, and opens one", async () => {
    api.leagues.push(
      fakeLeague({ leagueId: "l2", name: "Harbour", address: "harbour", creatorSubject: "sub-bob", seasons: [draftSeason([], { status: "complete", name: "2025" })] }),
      fakeLeague({ leagueId: "l3", name: "New One", address: "new-one" }),
    );
    openAt("/leagues");
    await waitFor(() => expect(names()).toEqual(["Eastwick Darts Winter · 2 divisions · 6 teams"]));
    expect(screen.getByRole("link", { name: "Leagues" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Ask for a code" })).toHaveAttribute("href", "mailto:info@dartsy.co.uk?subject=A%20code%20for%20Dartsy");
    await userEvent.click(screen.getByRole("tab", { name: "Finished" }));
    await waitFor(() => expect(names()).toEqual([expect.stringMatching(/^Harbour 2025/)]));
    await userEvent.click(screen.getByRole("tab", { name: "Mine" }));
    await waitFor(() => expect(names()).toEqual([expect.stringMatching(/^Eastwick/), expect.stringMatching(/^New One No season yet/)]));

    await userEvent.type(screen.getByRole("searchbox", { name: "Search leagues" }), "one");
    expect(names()).toHaveLength(1);
    await userEvent.type(screen.getByRole("searchbox", { name: "Search leagues" }), "x");
    expect(screen.getByText("No leagues here match.")).toBeInTheDocument();
    await userEvent.clear(screen.getByRole("searchbox", { name: "Search leagues" }));
    await click(/^New One/);
    expect(await screen.findByRole("heading", { name: "New One" })).toBeInTheDocument();
    // Back to the same list.
    await click("Back to Leagues");
    await waitFor(() => expect(router.history).toEqual(["/leagues?list=mine"]));
  });

  it("says when there are none, can try again, and creates one", async () => {
    api.leagues = [];
    api.fail("GET", /^\/leagues\?/, 500);
    openAt("/leagues");
    expect(await screen.findByText("The leagues couldn't be loaded.")).toBeInTheDocument();
    await click("Try again");
    expect(await screen.findByText("No leagues have a live season right now.")).toBeInTheDocument();
    await click("Create");
    expect(await screen.findByRole("heading", { name: "New League" })).toBeInTheDocument();
  });
});

describe("the administrators", () => {
  const PATH = "/leagues/eastwick/administrators";
  const ask = () => within(screen.getByRole("alertdialog"));
  const listed = () => within(screen.getByRole("list", { name: "Administrators" })).getAllByRole("listitem").map((item) => item.textContent);

  it("are invited by the creator with a link, shown once, that can be cancelled", async () => {
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    openAt(PATH);
    await screen.findByText(/^Administrators can enter results/);
    expect(listed()).toEqual(["Alice (you) Creator"]);
    await click("Invite an administrator");
    const link = await screen.findByText(/\/leagues\/join#a+b$/);
    await userEvent.click(ask().getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith(link.textContent);
    await userEvent.click(ask().getByRole("button", { name: "Done" }));
    expect(screen.getByText("Expires in 7 days")).toBeInTheDocument();
    await click(/^Cancel the invitation made/);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Unused invitations" })).not.toBeInTheDocument());
    await userEvent.click(screen.getAllByRole("button", { name: "Back to the League" })[0]!);
    expect(await screen.findByRole("heading", { name: "Eastwick Darts" })).toBeInTheDocument();
  });

  it("can be sent with the device's share sheet", async () => {
    const share = vi.fn().mockRejectedValue(new Error("closed"));
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    try {
      openAt(PATH);
      await screen.findByText(/^Administrators can enter results/);
      await click("Invite an administrator");
      await userEvent.click(await screen.findByRole("button", { name: "Share link" }));
      expect(share).toHaveBeenCalledWith({ title: "Help run Eastwick Darts on Dartsy", url: expect.stringMatching(/#a+b$/) });
      expect(toasts).toEqual([]);
    } finally {
      delete (navigator as { share?: unknown }).share;
    }
  });

  it("can't be invited past the limit, which an expired invitation doesn't count towards", async () => {
    api.leagues[0]!.invitations = [1, 2, 3, 4, -1].map((days) => invitation(days));
    openAt(PATH);
    await screen.findByText(/^Administrators can enter results/);
    expect(button("Invite an administrator")).toBeEnabled();
    api.leagues[0]!.invitations.push(invitation(5));
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(await screen.findByText(/^You have 5 unused invitations/)).toBeInTheDocument();
    expect(button("Invite an administrator")).toBeDisabled();
  });

  it("are removed by the creator", async () => {
    api.leagues[0]!.others = [MORGAN];
    openAt(PATH);
    await userEvent.click(await screen.findByRole("button", { name: "Remove Morgan" }));
    await userEvent.click(ask().getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await click("Remove Morgan");
    api.fail("DELETE", /administrators/, 500);
    await userEvent.click(ask().getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(toasts.at(-1)).toMatchObject({ title: "Couldn't Remove the Administrator" }));
    await userEvent.click(ask().getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(listed()).toEqual(["Alice (you) Creator"]));
    expect(toasts.at(-1)).toEqual({ title: "Morgan Has Been Removed" });
  });

  it.each([
    ["to its page, which they can still see", [live()], "/leagues/eastwick"],
    ["to the list, if it isn't live yet", [], "/leagues"],
  ])("can leave: %s", async (_, seasons, path) => {
    api.leagues = [fakeLeague({ seasons, others: [MORGAN] })];
    signInAs(MORGAN.subject);
    openAt(PATH);
    expect(await screen.findByText(/Only the league's creator can invite them/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Invite|Remove/ })).not.toBeInTheDocument();
    await click("Leave");
    await userEvent.click(ask().getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(router.location).toBe(path));
    expect(api.leagues[0]!.others).toEqual([]);
  });

  it("aren't shown to anyone else, and can be loaded again", async () => {
    signInAs("sub-bob");
    api.fail("GET", /^\/leagues\/eastwick$/, 500);
    openAt(PATH);
    expect(await screen.findByText("The administrators couldn't be loaded.")).toBeInTheDocument();
    await click("Try again");
    expect(await screen.findByText("Only a league's administrators can see who runs it.")).toBeInTheDocument();
  });
});

describe("an invitation", () => {
  const LINK = `/leagues/join#${INVITATION_CODE}`;
  beforeEach(() => {
    api.leagues[0]!.invitations = [invitation()];
    signInAs("sub-morgan");
  });

  it("is only used by accepting it, which leads to the league", async () => {
    openAt("/leagues");
    await screen.findByRole("list", { name: "Leagues" });
    act(() => router.push(LINK));
    expect(await screen.findByRole("heading", { name: "Help run Eastwick Darts" })).toBeInTheDocument();
    expect(api.leagues[0]!.invitations).toHaveLength(1);
    api.fail("POST", /accept$/, 500);
    await click("Become an administrator");
    await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Accept the Invitation" })]));
    await click("Become an administrator");
    expect(await screen.findByRole("button", { name: "Manage" })).toBeInTheDocument();
    expect(router.location).toBe("/leagues/eastwick");
    expect(api.leagues[0]!.invitations).toEqual([]);
  });

  it("can be turned down for a look at the league", async () => {
    openAt("/leagues");
    act(() => router.push(LINK));
    await userEvent.click(await screen.findByRole("button", { name: "Just view the league" }));
    expect(await screen.findByRole("heading", { name: "Eastwick Darts" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Manage" })).not.toBeInTheDocument();
    expect(api.leagues[0]!.invitations).toHaveLength(1);
  });

  it("goes straight to the league for someone who runs it, and stays unused", async () => {
    signInAs("sub-alice");
    openAt("/leagues");
    act(() => router.push(LINK));
    await waitFor(() => expect(router.location).toBe("/leagues/eastwick"));
    expect(api.leagues[0]!.invitations).toHaveLength(1);
  });

  it("can't be used once someone else has, even as it's being accepted", async () => {
    openAt("/leagues");
    act(() => router.push(LINK));
    await screen.findByRole("heading", { name: "Help run Eastwick Darts" });
    api.leagues[0]!.invitations = [];
    await click("Become an administrator");
    expect(await screen.findByRole("heading", { name: "This invitation can't be used" })).toBeInTheDocument();
    await click("See all leagues");
    await waitFor(() => expect(router.location).toBe("/leagues"));
  });

  it("can be checked again", async () => {
    openAt("/leagues");
    api.fail("POST", /check$/, "network");
    act(() => router.push(LINK));
    expect(await screen.findByText("The invitation couldn't be checked.")).toBeInTheDocument();
    await click("Try again");
    expect(await screen.findByRole("heading", { name: "Help run Eastwick Darts" })).toBeInTheDocument();
  });

  it("asks someone signed out to log in, and comes back to it", async () => {
    session.token = undefined;
    router.reset("/leagues");
    router.push(LINK);
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Log in or sign up" }));
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(LINK);
    expect(amplifyAuthModule.signInWithRedirect).toHaveBeenCalledTimes(1);
    expect(api.requests).toEqual([]);
    sessionStorage.clear();
    await click("Login");
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(LINK);
  });
});
