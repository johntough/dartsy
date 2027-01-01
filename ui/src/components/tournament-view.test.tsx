import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TournamentView from "@/components/tournament-view";
import { REFRESH_MS } from "@/hooks/use-tournament";
import { formatStart, toInputs, toStartsAt } from "@/lib/tournament-time";
import { registrant } from "@/test/fake-registrations";
import { api, fakeTournament, FUTURE, resetFakes, toasts, undrawnTournament } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);

const ID = "00000000-0000-4000-8000-000000000001";
const MINE = { creatorSubject: "sub-alice", creatorName: "Alice" };

beforeEach(() => {
  resetFakes();
});

function renderView() {
  const onBack = vi.fn();
  render(<TournamentView tournamentId={ID} onBack={onBack} />);
  return { onBack };
}

const stored = () => api.tournaments[0]!;
const round = (name: string) => screen.getByRole("region", { name });
const matches = (name: string) =>
  within(round(name))
    .getAllByRole("listitem")
    .map((item) => within(item).queryByRole("button") ?? within(item).getByRole("group"));
const labels = (name: string) => matches(name).map((match) => match.getAttribute("aria-label"));
const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const dialog = () => screen.getByRole("alertdialog");

describe("TournamentView", () => {
  describe("for everyone", () => {
    it("shows the tournament's details and its draw, byes included", async () => {
      api.tournaments = [fakeTournament({ players: ["Ann", "Bob", "Cat", "Dan", "Eve"], format: { kind: "byRound", earlierRounds: 3, quarterFinal: 5, semiFinal: 7, final: 9 } })];

      renderView();

      expect(screen.getByRole("status", { name: "Loading the tournament" })).toBeInTheDocument();
      expect(await screen.findByRole("heading", { name: "Friday Knockout" })).toBeInTheDocument();
      expect(screen.getByText("The Crown")).toBeInTheDocument();
      expect(screen.getByText("Run by Bob")).toBeInTheDocument();
      expect(screen.getByText("5 players")).toBeInTheDocument();
      expect(screen.getByText(formatStart("2026-12-11T19:00:00.000Z"))).toBeInTheDocument();
      expect(screen.queryByText(/Updated/)).toBeNull();
      expect(screen.getByText("Live")).toBeInTheDocument();
      expect(screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"))).toEqual([
        "Quarter-finals",
        "Semi-finals",
        "Final",
      ]);
      expect(within(round("Quarter-finals")).getByText("Best of 5")).toBeInTheDocument();
      expect(labels("Quarter-finals")).toEqual([
        "Quarter-finals: Ann has a bye",
        "Quarter-finals: Bob against Cat",
        "Quarter-finals: Dan has a bye",
        "Quarter-finals: Eve has a bye",
      ]);
      expect(labels("Semi-finals")).toEqual([
        "Semi-finals: Ann against to be decided",
        "Semi-finals: Dan against Eve",
      ]);
      expect(within(matches("Quarter-finals")[0]!).getByText("Bye")).toHaveClass("italic");
    });

    it("shows results: the winner's row filled, the scores and walkovers", async () => {
      api.tournaments = [fakeTournament({ results: [{ top: 2, bottom: 1 }, { walkover: "bottom" }, null] })];

      renderView();

      await waitFor(() =>
        expect(labels("Semi-finals")).toEqual([
          "Semi-finals: Ann 2, Bob 1",
          "Semi-finals: Cat –, Dan W/O",
        ]),
      );
      const ann = within(matches("Semi-finals")[0]!).getByText("Ann").parentElement!;
      expect(ann).toHaveClass("bg-primary");
      expect(within(matches("Semi-finals")[0]!).getByText("Bob").parentElement).not.toHaveClass("bg-primary");
      expect(labels("Final")).toEqual(["Final: Ann against Dan"]);
    });

    it("crowns the champion when the final is played", async () => {
      api.tournaments = [fakeTournament({ results: [{ top: 2, bottom: 0 }, { top: 2, bottom: 0 }, { top: 0, bottom: 2 }] })];

      renderView();

      expect(await screen.findByText("Cat wins!")).toBeInTheDocument();
      expect(screen.getByText("Complete")).toBeInTheDocument();
    });

    it("is read-only for anyone but its creator", async () => {
      api.tournaments = [fakeTournament()];

      renderView();

      await screen.findByRole("heading", { name: "Friday Knockout" });
      expect(screen.queryByRole("button", { name: /Enter result/ })).toBeNull();
      expect(screen.queryByRole("region", { name: "Manage Tournament" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
      expect(screen.queryByText("Select a match to enter its result.")).toBeNull();
    });

    it("says when the tournament doesn't exist", async () => {
      const { onBack } = renderView();

      expect(await screen.findByText(/This tournament doesn't exist/)).toBeInTheDocument();
      await userEvent.click(screen.getAllByRole("button", { name: "Back to Tournaments" })[0]!);
      expect(onBack).toHaveBeenCalledOnce();
    });

    it("offers to try again when it can't be loaded", async () => {
      api.tournaments = [fakeTournament()];
      api.fail("GET", /^\/tournaments\//, 500);
      renderView();

      await userEvent.click(await screen.findByRole("button", { name: "Try again" }));

      expect(await screen.findByRole("heading", { name: "Friday Knockout" })).toBeInTheDocument();
    });

    it("loads again every minute while it's visible, and keeps what it has if that fails", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      api.tournaments = [fakeTournament()];
      renderView();
      await screen.findByRole("heading", { name: "Friday Knockout" });

      stored().results[0] = { top: 2, bottom: 0 };
      stored().version = 2;
      await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
      await waitFor(() => expect(labels("Semi-finals")[0]).toBe("Semi-finals: Ann 2, Bob 0"));

      api.fail("GET", /^\/tournaments\//, "network");
      await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
      expect(labels("Semi-finals")[0]).toBe("Semi-finals: Ann 2, Bob 0");

      const gets = () => api.requests.filter((request) => request.method === "GET").length;
      const before = gets();
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
      expect(gets()).toBe(before);
    });

    it("loads again when the page becomes visible or gets focus", async () => {
      api.tournaments = [fakeTournament()];
      renderView();
      await screen.findByRole("heading", { name: "Friday Knockout" });
      const gets = () => api.requests.filter((request) => request.method === "GET").length;

      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("focus"));
      });

      await waitFor(() => expect(gets()).toBe(3));
    });

    describe("sharing", () => {
      it("uses the device's share sheet where there is one", async () => {
        const share = vi.fn(async () => {});
        Object.assign(navigator, { share });
        api.tournaments = [fakeTournament()];
        renderView();

        await userEvent.click(await screen.findByRole("button", { name: "Share" }));

        expect(share).toHaveBeenCalledWith({ title: "Friday Knockout", url: `${window.location.origin}/tournament?id=${ID}` });
        share.mockRejectedValueOnce(new DOMException("Share cancelled", "AbortError"));
        await click("Share");
        expect(toasts).toEqual([]);
        Reflect.deleteProperty(navigator, "share");
      });

      it("copies the link where there isn't, and shows it if it can't", async () => {
        const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
        api.tournaments = [fakeTournament()];
        renderView();

        await userEvent.click(await screen.findByRole("button", { name: "Share" }));
        expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/tournament?id=${ID}`);
        expect(toasts.at(-1)).toMatchObject({ title: "Link Copied" });

        writeText.mockRejectedValueOnce(new Error("denied"));
        await click("Share");
        expect(toasts.at(-1)).toMatchObject({ title: "Couldn't Copy the Link", description: expect.stringContaining(ID) });
      });
    });
  });

  describe("before the draw", () => {
    const playersShown = () => within(screen.getByRole("list", { name: /^Players \(/ })).getAllByRole("listitem").map((item) => item.textContent);
    const noDraw = () => screen.findByText("The draw hasn't been made yet.");

    it("shows anyone a summary: the details, the format and the players from A to Z, and no way to change it", async () => {
      api.tournaments = [
        undrawnTournament({
          players: ["Dan", "ann", "Eve", "Cat", "Bob"],
          format: { kind: "byRound", earlierRounds: 3, quarterFinal: 5, semiFinal: 7, final: 9 },
        }),
      ];
      renderView();

      expect(await noDraw()).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Friday Knockout" })).toBeInTheDocument();
      expect(screen.getByText("The Crown")).toBeInTheDocument();
      expect(screen.getByText(formatStart(FUTURE))).toBeInTheDocument();
      expect(screen.getByText("Run by Bob")).toBeInTheDocument();
      expect(screen.getByText("Upcoming")).toBeInTheDocument();
      expect(within(round("Format")).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
        "Quarter-finals: best of 5",
        "Semi-finals: best of 7",
        "Final: best of 9",
      ]);
      expect(screen.getByRole("heading", { name: "Players (5)" })).toBeInTheDocument();
      expect(playersShown()).toEqual(["ann", "Bob", "Cat", "Dan", "Eve"]);
      expect(screen.getByRole("button", { name: "Share" })).toBeInTheDocument();
      for (const name of ["Make the Draw", "Edit", "Delete"]) expect(screen.queryByRole("button", { name })).toBeNull();
    });

    it("turns into the bracket for a viewer when a refresh finds the draw", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      api.tournaments = [undrawnTournament()];
      renderView();
      await noDraw();

      api.tournaments = [fakeTournament({ version: 2 })];
      await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));

      await waitFor(() => expect(labels("Semi-finals")).toHaveLength(2));
      expect(screen.queryByText("The draw hasn't been made yet.")).toBeNull();
      expect(screen.queryByRole("heading", { name: /^Players/ })).toBeNull();
    });

    it("calls a tournament drawn early Upcoming until it starts", async () => {
      api.tournaments = [fakeTournament({ startsAt: FUTURE })];
      renderView();

      expect(await screen.findByText("Upcoming")).toBeInTheDocument();
      expect(labels("Semi-finals")).toHaveLength(2);
    });

    describe("for its creator", () => {
      beforeEach(() => {
        api.tournaments = [undrawnTournament(MINE)];
      });
      const dateBox = () => screen.getByLabelText("Date");
      const timeBox = () => screen.getByLabelText("Time");
      const set = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
      const openEdit = async () => {
        await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
        return dialog();
      };
      const save = () => within(dialog()).getByRole("button", { name: "Save Changes" });
      const lastChange = () => api.requests.filter((request) => request.method !== "GET").at(-1);

      it("makes the draw, once confirmed, and the bracket takes the players' place", async () => {
        renderView();
        await userEvent.click(await screen.findByRole("button", { name: "Make the Draw" }));
        expect(within(dialog()).getByText(/^4 players will be drawn at random\. Players can't be added or removed afterwards\.$/)).toBeInTheDocument();
        await userEvent.click(within(dialog()).getByRole("button", { name: "Not Yet" }));
        expect(lastChange()).toBeUndefined();

        await click("Make the Draw");
        await userEvent.click(within(dialog()).getByRole("button", { name: "Make the Draw" }));

        await waitFor(() => expect(labels("Semi-finals")).toHaveLength(2));
        expect(lastChange()).toEqual({ method: "POST", path: `/tournaments/${ID}/draw`, body: { expectedVersion: 1 } });
        expect(screen.queryByText("The draw hasn't been made yet.")).toBeNull();
        expect(screen.queryByRole("button", { name: "Make the Draw" })).toBeNull();
        expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
        expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
      });

      it("can't be asked for twice while it's being made", async () => {
        renderView();
        await userEvent.click(await screen.findByRole("button", { name: "Make the Draw" }));
        const release = api.hold("POST", /draw$/);
        await userEvent.click(within(dialog()).getByRole("button", { name: "Make the Draw" }));

        await waitFor(() => expect(screen.getByRole("button", { name: "Make the Draw" })).toBeDisabled());
        release();
        await waitFor(() => expect(labels("Semi-finals")).toHaveLength(2));
      });

      it("can be tried again when the draw fails", async () => {
        renderView();
        api.fail("POST", /draw$/, 500);
        await userEvent.click(await screen.findByRole("button", { name: "Make the Draw" }));
        await userEvent.click(within(dialog()).getByRole("button", { name: "Make the Draw" }));

        await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Make the Draw" })]));
        expect(screen.getByRole("button", { name: "Make the Draw" })).toBeEnabled();
      });

      it("shows the draw that was made on another device, rather than making a second", async () => {
        renderView();
        await userEvent.click(await screen.findByRole("button", { name: "Make the Draw" }));
        api.tournaments = [fakeTournament({ ...MINE, players: ["Dan", "Cat", "Bob", "Ann"], version: 2 })];

        await userEvent.click(within(dialog()).getByRole("button", { name: "Make the Draw" }));

        await waitFor(() => expect(labels("Semi-finals")[0]).toMatch(/^Semi-finals: Dan against Cat/));
        expect(toasts).toEqual([expect.objectContaining({ title: "This Tournament Was Updated Elsewhere" })]);
        expect(stored().version).toBe(2);
      });

      it("changes the date, time and maximum", async () => {
        const startsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
        const { date } = toInputs(startsAt);
        renderView();
        const open = await openEdit();
        expect(dateBox()).toHaveValue(toInputs(FUTURE).date);
        expect(timeBox()).toHaveValue(toInputs(FUTURE).time);

        set(dateBox(), date);
        set(timeBox(), "20:15");
        const maximum = within(open).getByRole("textbox", { name: "Maximum players" });
        expect(maximum).toHaveValue("32");
        await userEvent.clear(maximum);
        expect(maximum).toHaveAccessibleDescription("Choose a number from 4 to 512.");
        expect(save()).toBeDisabled();
        await userEvent.type(maximum, "16");
        expect(maximum).toHaveAccessibleDescription("From 4 to 512. Fewer can play.");
        await userEvent.click(save());

        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
        const edited = { startsAt: toStartsAt({ date, time: "20:15" })!, maxPlayers: 16 };
        expect(lastChange()).toEqual({ method: "PUT", path: `/tournaments/${ID}`, body: { ...edited, expectedVersion: 1 } });
        expect(playersShown()).toEqual(["Ann", "Bob", "Cat", "Dan"]);
        expect(screen.getByText(formatStart(edited.startsAt))).toBeInTheDocument();
      });

      it("can't take the maximum below the places taken", async () => {
        api.tournaments = [undrawnTournament({ ...MINE, players: ["Ann", "Bob", "Cat", "Dan", "Eve"], registrations: [registrant("Fay")] })];
        renderView();
        const maximum = within(await openEdit()).getByRole("textbox", { name: "Maximum players" });
        await userEvent.clear(maximum);
        await userEvent.type(maximum, "5");
        expect(maximum).toHaveAccessibleDescription("Choose a number from 6 to 512. It can't go below the places already taken.");
        expect(save()).toBeDisabled();
      });

      it("waits for 4 players to be confirmed, and says who the draw would leave behind", async () => {
        api.tournaments = [undrawnTournament({ ...MINE, players: ["Ann", "Bob", "Cat"], registrations: [registrant("Fay")] })];
        renderView();
        expect(await screen.findByRole("button", { name: "Make the Draw" })).toHaveAccessibleDescription("The draw needs at least 4 confirmed players. You have 3.");
        expect(screen.getByRole("button", { name: "Make the Draw" })).toBeDisabled();
        // Both have a place, though only those confirmed are listed.
        expect(screen.getByText("4 players")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Confirmed (3)" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Registered (1)" })).toBeInTheDocument();

        Object.assign(stored(), { players: ["Ann", "Bob", "Cat", "Dan"], version: 2 });
        act(() => window.dispatchEvent(new Event("focus")));
        await waitFor(() => expect(screen.getByRole("button", { name: "Make the Draw" })).toBeEnabled());
        await click("Make the Draw");
        expect(within(dialog()).getByText(/1 registered player hasn't been confirmed, and won't be in it\.$/)).toBeInTheDocument();
      });

      it("says when nobody has been added, and expects as many as there can be", async () => {
        const format = { kind: "byRound", earlierRounds: 3, quarterFinal: 5, semiFinal: 7, final: 9 } as const;
        api.tournaments = [undrawnTournament({ ...MINE, players: [], format })];
        renderView();
        expect(await screen.findByText("Nobody has been added yet.")).toBeInTheDocument();
        expect(screen.getByText("0 players")).toBeInTheDocument();
        expect(screen.getByText("Earlier rounds: best of 3")).toBeInTheDocument();
      });

      it("refuses a date that can't be chosen or an empty time, but keeps a start that's passed", async () => {
        api.tournaments = [undrawnTournament({ ...MINE, startsAt: "2026-12-01T19:00:00.000Z" })];
        renderView();
        await openEdit();
        expect(save()).toBeEnabled();

        set(dateBox(), "2020-01-01");
        expect(screen.getByText("Choose today or a later date")).toBeInTheDocument();
        expect(save()).toBeDisabled();
        set(dateBox(), toInputs("2026-12-01T19:00:00.000Z").date);
        set(timeBox(), "");
        expect(save()).toBeDisabled();
        set(timeBox(), toInputs("2026-12-01T19:00:00.000Z").time);
        await userEvent.click(save());

        await waitFor(() => expect(lastChange()?.body).toMatchObject({ startsAt: "2026-12-01T19:00:00.000Z" }));
      });

      it("never saves over a change made elsewhere while it was being edited, even one a refresh has shown", async () => {
        renderView();
        await openEdit();
        Object.assign(stored(), { players: ["Ann", "Bob", "Cat", "Dan", "Zed"], version: 2 });
        act(() => window.dispatchEvent(new Event("focus")));
        await waitFor(() => expect(screen.getByText("5 players")).toBeInTheDocument());

        await userEvent.click(save());

        await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "This Tournament Was Updated Elsewhere" })]));
        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
        expect(stored().players).toContain("Zed");
        expect(playersShown()).toContain("Zed");
      });

      it("keeps the changes, to try again, when they can't be saved, and can be cancelled", async () => {
        renderView();
        const open = await openEdit();
        await userEvent.type(within(open).getByRole("textbox", { name: "Maximum players" }), "{Backspace}6");
        api.fail("PUT", /^\/tournaments\//, 500);
        await userEvent.click(save());

        await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Save the Tournament" })]));
        expect(within(dialog()).getByRole("textbox", { name: "Maximum players" })).toHaveValue("36");
        await userEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
        expect(screen.queryByRole("alertdialog")).toBeNull();

        await openEdit();
        await userEvent.keyboard("{Escape}");
        expect(screen.queryByRole("alertdialog")).toBeNull();
      });

      it("deletes it", async () => {
        const { onBack } = renderView();
        await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
        expect(within(dialog()).getByText("It goes for everyone. This can't be undone.")).toBeInTheDocument();

        await userEvent.click(within(dialog()).getByRole("button", { name: "Delete Tournament" }));

        await waitFor(() => expect(onBack).toHaveBeenCalledOnce());
      });
    });
  });

  describe("for its creator", () => {
    beforeEach(() => {
      api.tournaments = [fakeTournament(MINE)];
    });

    const openMatch = async (name: RegExp) => {
      await userEvent.click(await screen.findByRole("button", { name }));
      return dialog();
    };

    it("enters a result, and the winner goes through", async () => {
      renderView();
      expect(await screen.findByText("Select a match to enter its result.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Final.*Enter result/ })).toBeNull();

      const open = await openMatch(/^Semi-finals: Ann against Bob\. Enter result$/);
      expect(within(open).getByRole("heading", { name: "Semi-finals, best of 3" })).toBeInTheDocument();
      expect(within(open).getByText(/First to 2 legs/)).toBeInTheDocument();
      expect(within(open).getByRole("button", { name: "Save Result" })).toBeDisabled();
      expect(within(open).getByRole("button", { name: "One leg fewer for Ann" })).toBeDisabled();
      expect(within(open).queryByRole("button", { name: "Clear result" })).toBeNull();

      await userEvent.click(within(open).getByRole("button", { name: "One leg more for Bob" }));
      await userEvent.click(within(open).getByRole("button", { name: "One leg more for Bob" }));
      expect(within(open).getByRole("button", { name: "One leg more for Bob" })).toBeDisabled();
      await userEvent.click(within(open).getByRole("button", { name: "One leg more for Ann" }));
      await userEvent.click(within(open).getByRole("button", { name: "Save Result" }));

      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(api.requests.at(-1)).toEqual({
        method: "PUT",
        path: `/tournaments/${ID}/matches/0`,
        body: { result: { top: 1, bottom: 2 }, expectedVersion: 1 },
      });
      expect(labels("Final")).toEqual(["Final: Bob against to be decided"]);
    });

    it("records a walkover, which can be switched back to a score", async () => {
      renderView();
      const open = await openMatch(/^Semi-finals: Cat against Dan/);

      await userEvent.click(within(open).getAllByRole("button", { name: "Walkover" })[1]!);
      expect(within(open).getAllByRole("button", { name: "Walkover" })[1]).toHaveAttribute("aria-pressed", "true");
      expect(within(open).getAllByRole("status").map((output) => output.textContent)).toEqual(["–", "–"]);
      await userEvent.click(within(open).getAllByRole("button", { name: "Walkover" })[1]!);
      expect(within(open).getByRole("button", { name: "Save Result" })).toBeDisabled();
      await userEvent.click(within(open).getAllByRole("button", { name: "Walkover" })[0]!);
      await userEvent.click(within(open).getByRole("button", { name: "Save Result" }));

      await waitFor(() => expect(labels("Semi-finals")[1]).toBe("Semi-finals: Cat W/O, Dan –. Change result"));
      expect(api.requests.at(-1)!.body).toEqual({ result: { walkover: "top" }, expectedVersion: 1 });
    });

    it("changes a score from a walkover with the steppers", async () => {
      api.tournaments = [fakeTournament({ ...MINE, results: [{ walkover: "top" }, null, null] })];
      renderView();
      const open = await openMatch(/^Semi-finals: Ann W\/O, Bob –\. Change result$/);

      await userEvent.click(within(open).getByRole("button", { name: "One leg fewer for Ann" }));

      expect(within(open).getAllByRole("button", { name: "Walkover" })[0]).toHaveAttribute("aria-pressed", "false");
      expect(within(open).getAllByRole("status").map((output) => output.textContent)).toEqual(["0", "0"]);
    });

    it("clears a result", async () => {
      api.tournaments = [fakeTournament({ ...MINE, results: [{ top: 2, bottom: 0 }, null, null] })];
      renderView();
      const open = await openMatch(/^Semi-finals: Ann 2, Bob 0\. Change result$/);
      expect(within(open).getAllByRole("status").map((output) => output.textContent)).toEqual(["2", "0"]);

      await userEvent.click(within(open).getByRole("button", { name: "Clear result" }));

      await waitFor(() => expect(labels("Semi-finals")[0]).toBe("Semi-finals: Ann against Bob. Enter result"));
      expect(api.requests.at(-1)!.body).toEqual({ result: null, expectedVersion: 1 });
    });

    it("closes the result without saving", async () => {
      renderView();
      const open = await openMatch(/^Semi-finals: Ann against Bob/);

      await userEvent.click(within(open).getByRole("button", { name: "Cancel" }));

      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(api.requests.some((request) => request.method === "PUT")).toBe(false);
    });

    it("can't be saved twice while it's saving", async () => {
      renderView();
      const open = await openMatch(/^Semi-finals: Ann against Bob/);
      await userEvent.click(within(open).getAllByRole("button", { name: "Walkover" })[0]!);
      const release = api.hold("PUT", /matches/);

      await userEvent.click(within(open).getByRole("button", { name: "Save Result" }));

      expect(within(open).getByRole("button", { name: "Saving…" })).toBeDisabled();
      expect(within(open).getByRole("button", { name: "Cancel" })).toBeDisabled();
      release();
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    });

    it("keeps the result open, to try again, when it can't be saved", async () => {
      renderView();
      const open = await openMatch(/^Semi-finals: Ann against Bob/);
      await userEvent.click(within(open).getAllByRole("button", { name: "Walkover" })[0]!);
      api.fail("PUT", /matches/, 500);

      await userEvent.click(within(open).getByRole("button", { name: "Save Result" }));

      await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Save the Result" })]));
      expect(within(dialog()).getByRole("button", { name: "Save Result" })).toBeEnabled();
    });

    it("reloads the draw, and says so, when it was changed elsewhere first", async () => {
      renderView();
      const open = await openMatch(/^Semi-finals: Ann against Bob/);
      stored().results[0] = { top: 0, bottom: 2 };
      stored().version = 2;

      await userEvent.click(within(open).getAllByRole("button", { name: "Walkover" })[0]!);
      await userEvent.click(within(open).getByRole("button", { name: "Save Result" }));

      await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "This Tournament Was Updated Elsewhere" })]));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      await waitFor(() => expect(labels("Semi-finals")[0]).toBe("Semi-finals: Ann 0, Bob 2. Change result"));
      expect(stored().results[0]).toEqual({ top: 0, bottom: 2 });
    });

    it("never shows an older copy over a newer one", async () => {
      renderView();
      await screen.findByRole("heading", { name: "Friday Knockout" });
      const refresh = api.hold("GET", /^\/tournaments\//);
      act(() => window.dispatchEvent(new Event("focus")));
      const open = await openMatch(/^Semi-finals: Ann against Bob/);
      await userEvent.click(within(open).getAllByRole("button", { name: "Walkover" })[0]!);
      await userEvent.click(within(open).getByRole("button", { name: "Save Result" }));
      await waitFor(() => expect(labels("Semi-finals")[0]).toMatch(/^Semi-finals: Ann W\/O/));

      // The refresh was answered after the save, with the tournament as it was before.
      stored().results[0] = null;
      stored().version = 1;
      refresh();
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(labels("Semi-finals")[0]).toMatch(/^Semi-finals: Ann W\/O/);
    });

    it("renames a player from a match", async () => {
      renderView();
      const open = await openMatch(/^Semi-finals: Cat against Dan/);

      await userEvent.click(within(open).getByRole("button", { name: "Rename Dan" }));
      const rename = dialog();
      expect(within(rename).getByRole("heading", { name: "Rename Dan" })).toBeInTheDocument();
      const box = within(rename).getByRole("textbox", { name: "Name" });
      expect(within(rename).getByRole("button", { name: "Save Name" })).toBeDisabled();
      await userEvent.clear(box);
      await userEvent.type(box, "cat");
      expect(within(rename).getByText("cat is already in the list")).toBeInTheDocument();
      expect(box).toHaveAttribute("aria-invalid", "true");
      expect(within(rename).getByRole("button", { name: "Save Name" })).toBeDisabled();
      await userEvent.clear(box);
      await userEvent.type(box, " Danny {Enter}");

      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(api.requests.at(-1)).toEqual({
        method: "PUT",
        path: `/tournaments/${ID}/players/3`,
        body: { name: "Danny", expectedVersion: 1 },
      });
      expect(labels("Semi-finals")[1]).toBe("Semi-finals: Cat against Danny. Enter result");
    });

    it("keeps the rename open when it can't be saved, and can cancel it back to the result", async () => {
      renderView();
      const open = await openMatch(/^Semi-finals: Ann against Bob/);
      await userEvent.click(within(open).getByRole("button", { name: "Rename Ann" }));
      await userEvent.type(within(dialog()).getByRole("textbox", { name: "Name" }), "e");
      api.fail("PUT", /players/, 500);

      await userEvent.click(within(dialog()).getByRole("button", { name: "Save Name" }));

      await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Rename the Player" })]));
      await userEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
      expect(within(dialog()).getByRole("heading", { name: "Semi-finals, best of 3" })).toBeInTheDocument();

      await userEvent.click(within(dialog()).getByRole("button", { name: "Rename Ann" }));
      await userEvent.keyboard("{Escape}");
      expect(within(dialog()).getByRole("heading", { name: "Semi-finals, best of 3" })).toBeInTheDocument();
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("deletes the tournament, once confirmed, and goes back", async () => {
      const { onBack } = renderView();
      await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
      expect(within(dialog()).getByRole("heading", { name: "Delete Friday Knockout?" })).toBeInTheDocument();
      await userEvent.click(within(dialog()).getByRole("button", { name: "Keep It" }));
      expect(api.tournaments).toHaveLength(1);

      await click("Delete");
      await userEvent.click(within(dialog()).getByRole("button", { name: "Delete Tournament" }));

      await waitFor(() => expect(onBack).toHaveBeenCalledOnce());
      expect(api.tournaments).toEqual([]);
    });

    it("stays when it can't be deleted", async () => {
      const { onBack } = renderView();
      api.fail("DELETE", /^\/tournaments\//, 500);
      await userEvent.click(await screen.findByRole("button", { name: "Delete" }));

      await userEvent.click(within(dialog()).getByRole("button", { name: "Delete Tournament" }));

      await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Delete the Tournament" })]));
      expect(onBack).not.toHaveBeenCalled();
    });

    it("has no matches to select once it's complete", async () => {
      api.tournaments = [fakeTournament({ ...MINE, results: [{ top: 2, bottom: 0 }, { top: 2, bottom: 0 }, { top: 0, bottom: 2 }] })];
      renderView();

      await screen.findByText("Cat wins!");
      expect(screen.queryByText("Select a match to enter its result.")).toBeNull();
      // Results can still be corrected.
      expect(screen.getByRole("button", { name: /^Final: Ann 0, Cat 2\. Change result$/ })).toBeInTheDocument();
    });
  });
});
