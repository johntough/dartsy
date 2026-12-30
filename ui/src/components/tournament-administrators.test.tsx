import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RETURN_TO_KEY } from "@/lib/return-to";
import { App } from "@/test/app";
import { amplifyAuthModule, api, fakeTournament, resetFakes, router, session, toasts, tournamentInvitationCode, undrawnTournament } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule);
vi.mock("@/components/amplify-provider", () => ({ default: ({ children }: { children: React.ReactNode }) => children }));

const ID = "00000000-0000-4000-8000-000000000001";
const PAGE = `/tournament?id=${ID}`;
const PATH = `/tournament/administrators?id=${ID}`;
const LINK = `/tournaments/join#${tournamentInvitationCode()}`;
const MINE = { creatorSubject: "sub-alice", creatorName: "Alice" };
const MORGAN = { adminId: "a2", subject: "sub-morgan", name: "Morgan" };
const invitation = () => ({
  invitationId: "i1",
  code: tournamentInvitationCode(),
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
});

beforeEach(() => {
  resetFakes();
  sessionStorage.clear();
  window.location.hash = "";
  api.tournaments = [fakeTournament(MINE)];
});

const stored = () => api.tournaments[0]!;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => userEvent.click(button(name));
const ask = () => within(screen.getByRole("alertdialog"));
const listed = () => within(screen.getByRole("list", { name: "Administrators" })).getAllByRole("listitem").map((item) => item.textContent);
const signInAs = (idpSubject: string) => (api.user = { ...api.user, idpSubject });
function openAt(path: string) {
  router.reset(path);
  render(<App />);
}

describe("a tournament's administrators", () => {
  it("are invited by the creator, from Manage Tournament, with a link that can be cancelled", async () => {
    openAt(PAGE);
    await userEvent.click(await screen.findByRole("button", { name: "Administrators" }));
    expect(router.location).toBe(PATH);
    expect(await screen.findByText(/^Administrators can make the draw.*Only you can invite them or delete the tournament\.$/)).toBeInTheDocument();
    expect(listed()).toEqual(["Alice (you) Creator"]);

    await click("Invite an administrator");
    expect(await screen.findByText(new RegExp(`/tournaments/join#${ID}\\.a{43}$`))).toBeInTheDocument();
    await userEvent.click(ask().getByRole("button", { name: "Done" }));
    expect(screen.getByText("Expires in 7 days")).toBeInTheDocument();
    await click(/^Cancel the invitation made/);
    await waitFor(() => expect(stored().invitations).toEqual([]));
    await userEvent.click(screen.getAllByRole("button", { name: "Back to the Tournament" })[0]!);
    expect(await screen.findByRole("heading", { name: "Friday Knockout" })).toBeInTheDocument();
  });

  it("are removed by the creator, once a change made elsewhere has been seen", async () => {
    stored().others = [MORGAN];
    openAt(PATH);
    await userEvent.click(await screen.findByRole("button", { name: "Remove Morgan" }));
    api.fail("DELETE", /administrators/, 409);
    await userEvent.click(ask().getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(toasts.at(-1)).toMatchObject({ title: "This Tournament Was Updated Elsewhere" }));
    await click("Remove Morgan");
    await userEvent.click(ask().getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(listed()).toEqual(["Alice (you) Creator"]));
    expect(toasts.at(-1)).toEqual({ title: "Morgan Has Been Removed" });
  });

  it("can leave, back to the tournament, which they can then only look at", async () => {
    stored().others = [MORGAN];
    signInAs(MORGAN.subject);
    openAt(PATH);
    expect(await screen.findByText(/Only the tournament's creator can invite them/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Invite|Remove/ })).toBeNull();
    await click("Leave");
    await userEvent.click(ask().getByRole("button", { name: "Leave" }));
    expect(await screen.findByRole("heading", { name: "Friday Knockout" })).toBeInTheDocument();
    expect(router.location).toBe(PAGE);
    expect(screen.queryByRole("region", { name: "Manage Tournament" })).toBeNull();
  });

  it("aren't shown to anyone else, and can be loaded again", async () => {
    signInAs("sub-zoe");
    api.fail("GET", /^\/tournaments\//, 500);
    openAt(PATH);
    expect(await screen.findByText("The administrators couldn't be loaded.")).toBeInTheDocument();
    await click("Try again");
    expect(await screen.findByText("Only a tournament's administrators can see who runs it.")).toBeInTheDocument();
  });

  it("can run it, but not delete it (D51)", async () => {
    api.tournaments = [undrawnTournament({ ...MINE, others: [MORGAN], scoring: { startingScore: 501, boardCount: 2 } })];
    signInAs(MORGAN.subject);
    openAt(PAGE);
    expect(await screen.findByRole("region", { name: "Manage Tournament" })).toBeInTheDocument();
    expect(screen.getByText("Run by Alice")).toBeInTheDocument();
    expect(button("Edit")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Pair/ })).toHaveLength(2);

    await click("Make the Draw");
    await userEvent.click(ask().getByRole("button", { name: "Make the Draw" }));
    await userEvent.click((await screen.findAllByRole("button", { name: /^Semi-finals: .* against/ }))[0]!);
    expect(ask().getByRole("button", { name: "Enter Result" })).toBeInTheDocument();
    expect(ask().getAllByRole("button", { name: /^Rename/ })).toHaveLength(2);
  });
});

describe("an invitation to help run a tournament", () => {
  beforeEach(() => {
    stored().invitations = [invitation()];
    signInAs(MORGAN.subject);
  });

  async function openLink() {
    openAt("/tournaments");
    await screen.findByRole("tab", { name: "Live" });
    act(() => router.push(LINK));
  }

  it("is only used by accepting it, which leads to the tournament", async () => {
    await openLink();
    expect(await screen.findByRole("heading", { name: "Help run Friday Knockout" })).toBeInTheDocument();
    expect(stored().invitations).toHaveLength(1);
    await click("Become an administrator");
    expect(await screen.findByRole("region", { name: "Manage Tournament" })).toBeInTheDocument();
    expect(router.location).toBe(PAGE);
    expect(stored().invitations).toEqual([]);
    expect(toasts).toEqual([{ title: "You Now Help Run Friday Knockout" }]);
  });

  it("goes straight to the tournament for someone who runs it, and stays unused", async () => {
    signInAs("sub-alice");
    await openLink();
    await waitFor(() => expect(router.location).toBe(PAGE));
    expect(stored().invitations).toHaveLength(1);
  });

  it("can't be used once it's gone, or can be turned down for a look", async () => {
    await openLink();
    await userEvent.click(await screen.findByRole("button", { name: "Just view the tournament" }));
    await waitFor(() => expect(router.location).toBe(PAGE));
    stored().invitations = [];
    act(() => router.push(LINK));
    expect(await screen.findByRole("heading", { name: "This invitation can't be used" })).toBeInTheDocument();
    await click("See all tournaments");
    await waitFor(() => expect(router.location).toBe("/tournaments"));
  });

  it("leaves the way to their profile open", async () => {
    await openLink();
    await screen.findByRole("heading", { name: "Help run Friday Knockout" });
    await click(/profile/i);
    await waitFor(() => expect(router.location).toBe("/profile"));
  });

  it("asks someone signed out to log in, and comes back to it", async () => {
    session.token = undefined;
    router.reset("/tournaments");
    router.push(LINK);
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Help run a tournament" })).toBeInTheDocument();
    await click("Log in or sign up");
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(LINK);
    expect(amplifyAuthModule.signInWithRedirect).toHaveBeenCalledTimes(1);
    expect(api.requests).toEqual([]);
  });
});
