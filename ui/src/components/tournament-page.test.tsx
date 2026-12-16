import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RETURN_TO_KEY } from "@/lib/return-to";
import { App } from "@/test/app";
import { amplifyAuthModule, api, fakeTournament, resetFakes, router, session, toasts } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule);

const ID = "00000000-0000-4000-8000-000000000001";
const PATH = `/tournament?id=${ID}`;

beforeEach(() => {
  resetFakes();
  sessionStorage.clear();
  api.tournaments = [fakeTournament()];
});

/** Opens a tournament's shared link: the first page the app shows. */
function openLink(path = PATH) {
  router.reset(path);
  render(<App />);
}

describe("the tournament page", () => {
  it("shows the draw to anyone signed in, under the Tournaments tab", async () => {
    openLink();

    expect(await screen.findByRole("heading", { name: "Friday Knockout" })).toBeInTheDocument();
    const tab = screen.getByRole("link", { name: "Tournaments" });
    expect(tab).toHaveAttribute("aria-current", "page");
  });

  it("goes back to the list, in its place when the link was the first page", async () => {
    openLink();
    await screen.findByRole("heading", { name: "Friday Knockout" });

    await userEvent.click(screen.getAllByRole("button", { name: "Back to Tournaments" })[1]!);

    expect(router.history).toEqual(["/tournaments"]);
  });

  it("goes back to where it was opened from", async () => {
    router.reset("/tournaments");
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: /^Friday Knockout/ }));
    expect(router.location).toBe(PATH);
    await screen.findByRole("heading", { name: "Friday Knockout" });

    await userEvent.click(screen.getAllByRole("button", { name: "Back to Tournaments" })[0]!);

    expect(router.history).toEqual(["/tournaments"]);
  });

  it("asks anyone else to log in, and comes back here afterwards", async () => {
    session.token = undefined;
    openLink();

    await userEvent.click(await screen.findByRole("button", { name: "Login" }));

    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(PATH);
    expect(amplifyAuthModule.signInWithRedirect).toHaveBeenCalledWith({ provider: "Google" });
    expect(api.requests.filter((r) => r.path.startsWith("/tournament"))).toEqual([]);
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("asks to log in when the session can't be read", async () => {
    session.error = new Error("refresh failed");
    openLink();

    expect(await screen.findByRole("heading", { name: "A Dartsy Tournament" })).toBeInTheDocument();
  });

  it("asks to log in again after logging out from it", async () => {
    openLink();
    await screen.findByRole("heading", { name: "Friday Knockout" });

    await userEvent.click(screen.getByRole("button", { name: "Logout" }));

    expect(await screen.findByRole("heading", { name: "A Dartsy Tournament" })).toBeInTheDocument();
  });

  it("says so when sign-in can't start", async () => {
    session.token = undefined;
    amplifyAuthModule.signInWithRedirect.mockRejectedValueOnce(new Error("no"));
    openLink();

    await userEvent.click(await screen.findByRole("button", { name: "Login" }));

    expect(toasts).toEqual([expect.objectContaining({ title: "Login Failed" })]);
  });

  it("says a link without an ID leads to no tournament", async () => {
    openLink("/tournament");

    expect(await screen.findByText(/This tournament doesn't exist/)).toBeInTheDocument();
  });
});
