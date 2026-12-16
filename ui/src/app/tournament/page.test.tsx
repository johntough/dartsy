import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TournamentPage from "@/app/tournament/page";
import { navigate } from "@/lib/navigate";
import { RETURN_TO_KEY } from "@/lib/return-to";
import { amplifyAuthModule, api, fakeTournament, resetFakes, session, toasts } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
vi.mock("@/lib/navigate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/navigate")>()),
  navigate: vi.fn(),
}));

const ID = "00000000-0000-4000-8000-000000000001";
const PATH = `/tournament?id=${ID}`;

beforeEach(() => {
  resetFakes();
  vi.mocked(navigate).mockReset();
  sessionStorage.clear();
  window.history.replaceState(null, "", PATH);
  api.tournaments = [fakeTournament()];
});

describe("the tournament page", () => {
  it("shows the draw to anyone signed in, and goes back to the list", async () => {
    render(<TournamentPage />);

    expect(await screen.findByRole("heading", { name: "Friday Knockout" })).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Back to Tournaments" })[1]!);
    expect(navigate).toHaveBeenCalledWith("/?view=tournaments");
  });

  it("asks anyone else to log in, and comes back here afterwards", async () => {
    session.token = undefined;
    render(<TournamentPage />);

    await userEvent.click(await screen.findByRole("button", { name: "Login" }));

    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe(PATH);
    expect(amplifyAuthModule.signInWithRedirect).toHaveBeenCalledWith({ provider: "Google" });
    expect(api.requests).toEqual([]);
  });

  it("asks to log in when the session can't be read", async () => {
    session.error = new Error("refresh failed");
    render(<TournamentPage />);

    expect(await screen.findByRole("button", { name: "Login" })).toBeInTheDocument();
  });

  it("says so when sign-in can't start", async () => {
    session.token = undefined;
    amplifyAuthModule.signInWithRedirect.mockRejectedValueOnce(new Error("no"));
    render(<TournamentPage />);

    await userEvent.click(await screen.findByRole("button", { name: "Login" }));

    expect(toasts).toEqual([expect.objectContaining({ title: "Login Failed" })]);
  });

  it("says a link without an ID leads to no tournament", async () => {
    window.history.replaceState(null, "", "/tournament");
    render(<TournamentPage />);

    expect(await screen.findByText(/This tournament doesn't exist/)).toBeInTheDocument();
  });
});
