import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TournamentWizard from "@/components/tournament-wizard";
import { dateLimits, toStartsAt } from "@/lib/tournament-time";
import { api, fakeTournament, resetFakes, session, toasts } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);

beforeEach(() => {
  resetFakes();
  api.tournaments = [fakeTournament({ venueName: "The Rose & Crown" })];
});

function renderWizard() {
  const onCreated = vi.fn();
  const onCancel = vi.fn();
  render(<TournamentWizard onCreated={onCreated} onCancel={onCancel} />);
  return { onCreated, onCancel };
}

const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const venueBox = () => screen.getByRole("combobox", { name: "Venue" });
const playerBox = () => screen.getByRole("textbox", { name: "Player name" });
const players = () => within(screen.getByRole("list", { name: "Players" })).queryAllByRole("listitem").map((li) => li.textContent);

const dateBox = () => screen.getByLabelText("Date");
const timeBox = () => screen.getByLabelText("Time");
const set = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
/** A date that can always be chosen: this day next year, the last one offered. */
const DATE = dateLimits(new Date()).max;

/** Fills in step 1 with a new venue, a date and a time, and goes on to the players. */
async function toPlayers(venue = "The Bell") {
  await userEvent.type(venueBox(), venue);
  set(dateBox(), DATE);
  set(timeBox(), "19:30");
  await click("Next");
}

async function addPlayers(...names: string[]) {
  for (const name of names) await userEvent.type(playerBox(), `${name}{Enter}`);
}

describe("TournamentWizard", () => {
  describe("step 1", () => {
    it("starts with a dated name, best of 5 throughout, and says tournaments are public", async () => {
      renderWizard();

      expect(screen.getByRole("textbox", { name: "Tournament name" })).toHaveValue(
        `Tournament ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`,
      );
      expect(screen.getByRole("switch", { name: "Keep format throughout tournament" })).toBeChecked();
      expect(screen.getByRole("slider", { name: "Best of" })).toHaveAttribute("aria-valuenow", "5");
      expect(screen.getByText("Tournaments are visible to all Dartsy players.")).toBeInTheDocument();
      expect(screen.getByText("Step 1 of 2: Name, venue, date and format")).toBeInTheDocument();
    });

    it("needs a name, a venue, a date and a time to go on, the last two empty to start with", async () => {
      renderWizard();
      const next = () => screen.getByRole("button", { name: "Next" });
      expect(next()).toBeDisabled();
      expect(dateBox()).toHaveValue("");
      expect(timeBox()).toHaveValue("");

      await userEvent.type(venueBox(), "The Bell");
      expect(next()).toBeDisabled();
      set(dateBox(), DATE);
      expect(next()).toBeDisabled();
      set(timeBox(), "19:30");
      expect(next()).toBeEnabled();
      set(dateBox(), "");
      expect(next()).toBeDisabled();
      set(dateBox(), DATE);

      await userEvent.clear(screen.getByRole("textbox", { name: "Tournament name" }));
      expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    });

    it("offers today to this day next year, and says why another date can't be chosen", async () => {
      renderWizard();
      await userEvent.type(venueBox(), "The Bell");
      set(timeBox(), "19:30");
      const { min, max } = dateLimits(new Date());
      expect(dateBox()).toHaveAttribute("min", min);
      expect(dateBox()).toHaveAttribute("max", max);

      set(dateBox(), "2020-01-01");
      expect(screen.getByText("Choose today or a later date")).toBeInTheDocument();
      expect(dateBox()).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
      set(dateBox(), "2999-01-01");
      expect(screen.getByText("Choose a date within the next year")).toBeInTheDocument();
      set(dateBox(), min);
      expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
    });

    it("refuses a venue match-engine wouldn't accept", async () => {
      renderWizard();
      set(dateBox(), DATE);
      set(timeBox(), "19:30");
      await userEvent.type(venueBox(), "?!");

      expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    });

    it("asks for a best of for each stage when the format changes by round, odd numbers only", async () => {
      renderWizard();
      await userEvent.click(screen.getByRole("switch", { name: "Keep format throughout tournament" }));

      const sliders = screen.getAllByRole("slider");
      expect(sliders.map((slider) => slider.getAttribute("aria-label"))).toEqual([
        "Earlier rounds: best of",
        "Quarter-finals: best of",
        "Semi-finals: best of",
        "Final: best of",
      ]);
      expect(sliders.map((slider) => slider.getAttribute("aria-valuenow"))).toEqual(["3", "5", "7", "9"]);
      expect(screen.getByText(/Earlier rounds apply with 9 or more players/)).toBeInTheDocument();

      act(() => sliders[3]!.focus());
      await userEvent.keyboard("{ArrowRight}");
      expect(screen.getByRole("slider", { name: "Final: best of" })).toHaveAttribute("aria-valuenow", "11");
      for (const [index, name] of ["Earlier rounds", "Quarter-finals", "Semi-finals"].entries()) {
        act(() => screen.getAllByRole("slider")[index]!.focus());
        await userEvent.keyboard("{ArrowLeft}");
        expect(screen.getByRole("slider", { name: `${name}: best of` })).toHaveAttribute(
          "aria-valuenow",
          String([1, 3, 5][index]),
        );
      }
    });
  });

  describe("step 2", () => {
    it("adds each name on Enter, keeping the keyboard up, newest at the top", async () => {
      renderWizard();
      await toPlayers();

      await addPlayers("Ann", "Bob");

      expect(players()).toEqual(["Bob", "Ann"]);
      expect(playerBox()).toHaveValue("");
      expect(playerBox()).toHaveFocus();
      expect(screen.getByText(/^2 players/)).toBeInTheDocument();
    });

    it("adds with the Add button, which needs a name", async () => {
      renderWizard();
      await toPlayers();
      expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();

      await userEvent.type(playerBox(), "Ann");
      await click("Add");

      expect(players()).toEqual(["Ann"]);
      expect(screen.getByText(/^1 player \(/)).toBeInTheDocument();
    });

    it("says why a name can't be added, and keeps it to correct", async () => {
      renderWizard();
      await toPlayers();
      await addPlayers("Ann", "ann");

      expect(screen.getByText("ann is already in the list")).toBeInTheDocument();
      expect(playerBox()).toHaveValue("ann");
      expect(players()).toEqual(["Ann"]);
    });

    it("adds every line of a pasted list", async () => {
      renderWizard();
      await toPlayers();
      act(() => playerBox().focus());

      await userEvent.paste("Ann\nBob\r\nCat");

      expect(players()).toEqual(["Cat", "Bob", "Ann"]);
    });

    it("pastes a single name into the box as usual", async () => {
      renderWizard();
      await toPlayers();
      act(() => playerBox().focus());

      await userEvent.paste("Ann");

      expect(playerBox()).toHaveValue("Ann");
      expect(players()).toEqual([]);
    });

    it("removes a player", async () => {
      renderWizard();
      await toPlayers();
      await addPlayers("Ann", "Bob");

      await click("Remove Ann");

      expect(players()).toEqual(["Bob"]);
    });

    it("keeps the players, date and time when going back to step 1 and on again", async () => {
      renderWizard();
      await toPlayers();
      await addPlayers("Ann");

      await click("Back");
      expect(venueBox()).toHaveValue("The Bell");
      expect(dateBox()).toHaveValue(DATE);
      expect(timeBox()).toHaveValue("19:30");
      await click("Next");

      expect(players()).toEqual(["Ann"]);
    });

    it("needs 4 players", async () => {
      renderWizard();
      await toPlayers();
      await addPlayers("Ann", "Bob", "Cat");
      expect(screen.getByRole("button", { name: "Create Tournament" })).toBeDisabled();

      await addPlayers("Dan");
      expect(screen.getByRole("button", { name: "Create Tournament" })).toBeEnabled();
    });
  });

  describe("creating it", () => {
    it("sends the tournament as entered, and makes no draw", async () => {
      const { onCreated } = renderWizard();
      await userEvent.clear(screen.getByRole("textbox", { name: "Tournament name" }));
      await userEvent.type(screen.getByRole("textbox", { name: "Tournament name" }), "  Friday Cup ");
      await userEvent.click(screen.getByRole("switch", { name: "Keep format throughout tournament" }));
      await toPlayers(" The Bell ");
      await addPlayers("Ann", "Bob", "Cat", "Dan", "Eve");

      await click("Create Tournament");

      await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
      const sent = api.requests.find((request) => request.method === "POST")!.body;
      expect(sent).toEqual({
        tournamentId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        name: "Friday Cup",
        venueName: "The Bell",
        startsAt: toStartsAt({ date: DATE, time: "19:30" }),
        format: { kind: "byRound", earlierRounds: 3, quarterFinal: 5, semiFinal: 7, final: 9 },
        players: ["Ann", "Bob", "Cat", "Dan", "Eve"],
      });
      expect(onCreated.mock.calls[0]![0]).toMatchObject({ name: "Friday Cup", playerCount: 5, isCreator: true, status: "upcoming", rounds: [] });
    });

    it("sends the starting score and boards of one scored on boards", async () => {
      renderWizard();
      expect(screen.getByRole("tab", { name: "Draw only" })).toHaveAttribute("aria-selected", "true");
      expect(screen.queryByRole("slider", { name: "Number of boards" })).toBeNull();
      await userEvent.click(screen.getByRole("tab", { name: "Draw and scoring" }));
      expect(screen.getByRole("tab", { name: "501" })).toHaveAttribute("aria-selected", "true");
      expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
        "Draw only",
        "Draw and scoring",
        "Draw, scoring & live viewing (reserved for admin users)",
        "301",
        "501",
        "801",
        "1001",
      ]);
      const boards = screen.getByRole("slider", { name: "Number of boards" });
      expect(["aria-valuemin", "aria-valuenow", "aria-valuemax"].map((name) => boards.getAttribute(name))).toEqual(["1", "4", "8"]);

      await userEvent.click(screen.getByRole("tab", { name: "301" }));
      act(() => boards.focus());
      await userEvent.keyboard("{ArrowRight}{ArrowRight}");
      await toPlayers();
      await addPlayers("Ann", "Bob", "Cat", "Dan");
      await click("Create Tournament");

      await waitFor(() => expect(api.tournaments).toHaveLength(2));
      expect(api.requests.at(-1)?.body).toMatchObject({ scoring: { startingScore: 301, boardCount: 6 } });
    });

    it("shows live viewing locked, as reserved for admin users, to anyone outside its group (tournament-live-viewing, D4)", async () => {
      renderWizard();
      await waitFor(() => expect(venueBox()).toHaveAttribute("placeholder", "Where is it being played?"));

      const locked = screen.getByRole("tab", { name: "Draw, scoring & live viewing (reserved for admin users)" });
      expect(locked).toBeDisabled();
      expect(screen.getByText("Live viewing is reserved for admin users.")).toBeInTheDocument();
      await userEvent.click(locked);
      expect(screen.getByRole("tab", { name: "Draw only" })).toHaveAttribute("aria-selected", "true");
      expect(locked).toHaveAttribute("aria-selected", "false");
    });

    it("offers live viewing to members of its group, and sends it with the scoring (tournament-live-viewing, D4)", async () => {
      session.groups = ["admins", "dartsy-live-viewing"];
      renderWizard();
      const live = await screen.findByRole("tab", { name: "Draw, scoring & live viewing" });
      expect(live).toBeEnabled();
      expect(screen.queryByText("Live viewing is reserved for admin users.")).toBeNull();
      await userEvent.click(live);
      expect(screen.getByText(/anyone signed in can watch a live match from the bracket/)).toBeInTheDocument();
      expect(screen.getByRole("slider", { name: "Number of boards" })).toBeInTheDocument();
      await toPlayers();
      await addPlayers("Ann", "Bob", "Cat", "Dan");
      await click("Create Tournament");

      await waitFor(() => expect(api.tournaments).toHaveLength(2));
      expect(api.requests.at(-1)?.body).toMatchObject({ scoring: { startingScore: 501, boardCount: 4, liveViewing: true } });
    });

    it("sends no live viewing for Draw and scoring, even for a member", async () => {
      session.groups = ["dartsy-live-viewing"];
      renderWizard();
      await userEvent.click(await screen.findByRole("tab", { name: "Draw, scoring & live viewing" }));
      await userEvent.click(screen.getByRole("tab", { name: "Draw and scoring" }));
      await toPlayers();
      await addPlayers("Ann", "Bob", "Cat", "Dan");
      await click("Create Tournament");

      await waitFor(() => expect(api.tournaments).toHaveLength(2));
      expect((api.requests.at(-1)?.body as { scoring: object }).scoring).toEqual({ startingScore: 501, boardCount: 4 });
    });

    it("uses a saved venue's own name however it was typed", async () => {
      renderWizard();
      await waitFor(() => expect(venueBox()).toHaveAttribute("placeholder", "Where is it being played?"));
      await toPlayers("the rose and crown");
      await addPlayers("Ann", "Bob", "Cat", "Dan");

      await click("Create Tournament");

      await waitFor(() => expect(api.tournaments).toHaveLength(2));
      expect(api.requests.find((request) => request.method === "POST")!.body).toMatchObject({
        venueName: "The Rose & Crown",
        format: { kind: "fixed", bestOf: 5 },
      });
    });

    it("can be tried again after a failure, with the same tournament ID", async () => {
      const { onCreated } = renderWizard();
      await toPlayers();
      await addPlayers("Ann", "Bob", "Cat", "Dan");
      api.fail("POST", /^\/tournaments$/, "network");

      await click("Create Tournament");

      await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Create the Tournament" })]));
      expect(screen.getByRole("button", { name: "Create Tournament" })).toBeEnabled();
      await click("Create Tournament");
      await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
      const ids = api.requests.filter((request) => request.method === "POST").map((request) => (request.body as { tournamentId: string }).tournamentId);
      expect(ids[0]).toBe(ids[1]);
    });

    it("can't be asked for twice while it's being made", async () => {
      renderWizard();
      await toPlayers();
      await addPlayers("Ann", "Bob", "Cat", "Dan");
      const release = api.hold("POST", /^\/tournaments$/);

      await click("Create Tournament");

      expect(screen.getByRole("button", { name: "Creating…" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
      release();
    });
  });

  it("cancels from step 1", async () => {
    const { onCancel } = renderWizard();

    await click("Cancel");

    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("still takes a venue when the saved venues can't be loaded", async () => {
    api.fail("GET", /^\/venues$/, 500);
    renderWizard();

    await waitFor(() => expect(venueBox()).toHaveAttribute("placeholder", "Where is it being played?"));
    await toPlayers();
    expect(playerBox()).toBeInTheDocument();
  });
});
