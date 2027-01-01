import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TournamentWizard from "@/components/tournament-wizard";
import { dateLimits, toStartsAt } from "@/lib/tournament-time";
import { api, fakeTournament, resetFakes, toasts } from "@/test/fakes";
import { TOURNAMENT_CODE } from "@/test/fake-match-engine";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);

beforeEach(() => {
  resetFakes();
  api.tournaments = [fakeTournament({ venueName: "The Rose & Crown" })];
});

function openWizard() {
  const onCreated = vi.fn();
  const onCancel = vi.fn();
  render(<TournamentWizard onCreated={onCreated} onCancel={onCancel} />);
  return { onCreated, onCancel };
}

/** Opened, and past the code. */
async function renderWizard() {
  const opened = openWizard();
  await enterCode(TOURNAMENT_CODE);
  await screen.findByRole("textbox", { name: "Tournament name" });
  return opened;
}

const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const codeBox = () => screen.getByRole("textbox", { name: "Code" });
const enterCode = (code: string) => userEvent.type(codeBox(), `${code}{Enter}`);
const venueBox = () => screen.getByRole("combobox", { name: "Venue" });
const playerBox = () => screen.getByRole("textbox", { name: "Player name" });
const players = () => {
  const list = screen.queryByRole("list", { name: "Players" });
  return list === null ? [] : within(list).getAllByRole("listitem").map((li) => li.textContent);
};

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
  it("leads to the guide, in a tab of its own", () => {
    openWizard();
    const guide = screen.getByRole("link", { name: /^Read how to run a tournament/ });
    expect(guide).toHaveAttribute("href", "/guides/run-a-tournament");
    expect(guide).toHaveAttribute("target", "_blank");
  });

  it("asks for care with players' names, where they're typed", async () => {
    await renderWizard();
    await toPlayers();
    expect(screen.getByText("Check players are happy to be listed. For under-18s, ask a parent or guardian.")).toBeInTheDocument();
  });

  describe("the code (creation-codes, D11)", () => {
    const problem = "This code can't be used. Check it, or ask for a new one.";

    it("comes first, says why, and is checked without being used", async () => {
      const { onCancel } = openWizard();
      expect(screen.getByText("Creating a tournament needs a code while Dartsy is being tested. It's free.")).toBeInTheDocument();
      expect(screen.getByText("Step 1 of 3: Code")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
      await userEvent.type(codeBox(), "  {Enter}");
      expect(api.requests.filter(({ path }) => path.includes("codes"))).toEqual([]);
      await click("Cancel");
      expect(onCancel).toHaveBeenCalledOnce();

      await userEvent.clear(codeBox());
      await userEvent.type(codeBox(), TOURNAMENT_CODE);
      const answer = api.hold("POST", /codes\/check$/);
      await click("Next");
      expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
      await userEvent.type(codeBox(), "{Enter}");
      answer();
      expect(await screen.findByText(/^Step 2 of 3/)).toBeInTheDocument();
      expect(api.requests.filter(({ path }) => path.includes("codes"))).toHaveLength(1);
      expect(api.tournamentCodes).toEqual([TOURNAMENT_CODE]);
    });

    it("says when it can't be used, is for a league, or couldn't be checked", async () => {
      openWizard();
      await enterCode("T-0000-0000-0000");
      expect(await screen.findByText(problem)).toBeInTheDocument();
      expect(codeBox()).toHaveAttribute("aria-invalid", "true");
      await userEvent.clear(codeBox());
      expect(screen.queryByText(problem)).toBeNull();

      await enterCode("L-7K4M-Q2XP-9RWD");
      expect(screen.getByText("That's a league code. This needs a tournament code.")).toBeInTheDocument();
      expect(api.requests.filter(({ path }) => path.includes("codes"))).toHaveLength(1);

      await userEvent.clear(codeBox());
      api.fail("POST", /codes\/check$/, 429);
      await enterCode(TOURNAMENT_CODE);
      expect(await screen.findByText("Couldn't check the code. Please try again.")).toBeInTheDocument();
      await click("Next");
      expect(await screen.findByText(/^Step 2 of 3/)).toBeInTheDocument();
    });

    it("isn't checked again on the way back through, as it may have made the tournament", async () => {
      await renderWizard();
      await click("Back");
      expect(codeBox()).toHaveValue(TOURNAMENT_CODE);
      api.tournamentCodes = [];
      await click("Next");
      expect(screen.getByText(/^Step 2 of 3/)).toBeInTheDocument();
    });

    it("is asked for again if it's been used by the end, keeping everything else", async () => {
      const { onCreated } = await renderWizard();
      await toPlayers();
      await addPlayers("Ann", "Bob", "Cat", "Dan");
      api.tournamentCodes = [];
      await click("Create Tournament");
      expect(await screen.findByText(problem)).toBeInTheDocument();
      expect(toasts).toEqual([]);
      await click("Next");
      expect(await screen.findByText(problem)).toBeInTheDocument();

      api.tournamentCodes = ["T-NEW"];
      await userEvent.clear(codeBox());
      await enterCode("T-NEW");
      await screen.findByText(/^Step 2 of 3/);
      expect(venueBox()).toHaveValue("The Bell");
      await click("Next");
      expect(players()).toHaveLength(4);
      await click("Create Tournament");
      await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
      expect(api.requests.at(-1)?.body).toMatchObject({ code: "T-NEW" });
    });
  });

  describe("step 1", () => {
    it("starts with a dated name, best of 5 throughout, and says tournaments are public", async () => {
      await renderWizard();

      expect(screen.getByRole("textbox", { name: "Tournament name" })).toHaveValue(
        `Tournament ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`,
      );
      expect(screen.getByRole("switch", { name: "Keep format throughout tournament" })).toBeChecked();
      expect(screen.getByRole("slider", { name: "Best of" })).toHaveAttribute("aria-valuenow", "5");
      expect(screen.getByText("Tournaments are visible to all Dartsy players.")).toBeInTheDocument();
      expect(screen.getByText("Step 2 of 3: Name, venue, date and format")).toBeInTheDocument();
    });

    it("needs a name, a venue, a date and a time to go on, the last two empty to start with", async () => {
      await renderWizard();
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
      await renderWizard();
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
      await renderWizard();
      set(dateBox(), DATE);
      set(timeBox(), "19:30");
      await userEvent.type(venueBox(), "?!");

      expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    });

    it("asks for a best of for each stage when the format changes by round, odd numbers only", async () => {
      await renderWizard();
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
      await renderWizard();
      await toPlayers();

      await addPlayers("Ann", "Bob");

      expect(players()).toEqual(["Bob", "Ann"]);
      expect(playerBox()).toHaveValue("");
      expect(playerBox()).toHaveFocus();
      expect(screen.getByText(/^2 players/)).toBeInTheDocument();
    });

    it("adds with the Add button, which needs a name", async () => {
      await renderWizard();
      await toPlayers();
      expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();

      await userEvent.type(playerBox(), "Ann");
      await click("Add");

      expect(players()).toEqual(["Ann"]);
      expect(screen.getByText(/^1 player, of up to 32\. The draw needs at least 4\./)).toBeInTheDocument();
    });

    it("says why a name can't be added, and keeps it to correct", async () => {
      await renderWizard();
      await toPlayers();
      await addPlayers("Ann", "ann");

      expect(screen.getByText("ann is already in the list")).toBeInTheDocument();
      expect(playerBox()).toHaveValue("ann");
      expect(players()).toEqual(["Ann"]);
    });

    it("adds every line of a pasted list", async () => {
      await renderWizard();
      await toPlayers();
      act(() => playerBox().focus());

      await userEvent.paste("Ann\nBob\r\nCat");

      expect(players()).toEqual(["Cat", "Bob", "Ann"]);
    });

    it("pastes a single name into the box as usual", async () => {
      await renderWizard();
      await toPlayers();
      act(() => playerBox().focus());

      await userEvent.paste("Ann");

      expect(playerBox()).toHaveValue("Ann");
      expect(players()).toEqual([]);
    });

    it("removes a player", async () => {
      await renderWizard();
      await toPlayers();
      await addPlayers("Ann", "Bob");

      await click("Remove Ann");

      expect(players()).toEqual(["Bob"]);
    });

    it("keeps the players, date and time when going back to step 1 and on again", async () => {
      await renderWizard();
      await toPlayers();
      await addPlayers("Ann");

      await click("Back");
      expect(venueBox()).toHaveValue("The Bell");
      expect(dateBox()).toHaveValue(DATE);
      expect(timeBox()).toHaveValue("19:30");
      await click("Next");

      expect(players()).toEqual(["Ann"]);
    });

    it("needs no players, as they can be added until the draw", async () => {
      const { onCreated } = await renderWizard();
      await toPlayers();
      await click("Create Tournament");
      await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
      expect(onCreated.mock.calls[0]![0]).toMatchObject({ players: [], playerCount: 0, registration: { maxPlayers: 32, isOpen: true } });
    });

    it("can be left for only its director to add players to", async () => {
      await renderWizard();
      await toPlayers();
      const open = () => screen.getByRole("switch", { name: "Players can register" });
      expect(open()).toHaveAccessibleDescription(/^Anyone signed in to Dartsy can put their name down/);
      await userEvent.click(open());
      expect(open()).toHaveAccessibleDescription(/^Only you, and any administrators you invite, can add players/);
      await click("Create Tournament");
      await waitFor(() => expect(api.tournaments).toHaveLength(2));
      expect(api.tournaments[1]!.isRegistrationOpen).toBe(false);
    });

    it("takes no more than the maximum, and says so if it's lowered below those entered", async () => {
      await renderWizard();
      const maximum = () => screen.getByRole("textbox", { name: "Maximum players" });
      const setMaximum = async (typed: string) => {
        await userEvent.clear(maximum());
        await userEvent.type(maximum(), typed);
      };
      await setMaximum("5");
      await toPlayers();
      await addPlayers("Ann", "Bob", "Cat", "Dan", "Eve", "Fay");
      expect(screen.getByText("This tournament can have at most 5 players")).toBeInTheDocument();
      await click("Back");
      await setMaximum("3");
      expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
      await setMaximum("4");
      await click("Next");
      expect(screen.getByText("That's 1 too many. Remove some players, or raise the maximum.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Create Tournament" })).toBeDisabled();
    });
  });

  describe("creating it", () => {
    it("sends the tournament as entered, and makes no draw", async () => {
      const { onCreated } = await renderWizard();
      await userEvent.clear(screen.getByRole("textbox", { name: "Tournament name" }));
      await userEvent.type(screen.getByRole("textbox", { name: "Tournament name" }), "  Friday Cup ");
      await userEvent.click(screen.getByRole("switch", { name: "Keep format throughout tournament" }));
      await toPlayers(" The Bell ");
      await addPlayers("Ann", "Bob", "Cat", "Dan", "Eve");

      await click("Create Tournament");

      await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
      const sent = api.requests.find((request) => request.method === "POST" && request.path === "/tournaments")!.body;
      expect(sent).toEqual({
        tournamentId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        name: "Friday Cup",
        venueName: "The Bell",
        startsAt: toStartsAt({ date: DATE, time: "19:30" }),
        format: { kind: "byRound", earlierRounds: 3, quarterFinal: 5, semiFinal: 7, final: 9 },
        players: ["Ann", "Bob", "Cat", "Dan", "Eve"],
        maxPlayers: 32,
        isRegistrationOpen: true,
        code: TOURNAMENT_CODE,
      });
      expect(onCreated.mock.calls[0]![0]).toMatchObject({ name: "Friday Cup", playerCount: 5, isCreator: true, status: "upcoming", rounds: [] });
    });

    it("sends the starting score and boards of one scored on boards", async () => {
      await renderWizard();
      expect(screen.getByRole("tab", { name: "Draw only" })).toHaveAttribute("aria-selected", "true");
      expect(screen.queryByRole("slider", { name: "Number of boards" })).toBeNull();
      await userEvent.click(screen.getByRole("tab", { name: "Draw and scoring" }));
      expect(screen.getByRole("tab", { name: "501" })).toHaveAttribute("aria-selected", "true");
      expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
        "Draw only",
        "Draw and scoring",
        "Draw, scoring & live viewing",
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

    it("offers live viewing, and sends it with the scoring (tournament-live-viewing, D4)", async () => {
      await renderWizard();
      const live = await screen.findByRole("tab", { name: "Draw, scoring & live viewing" });
      expect(live).toBeEnabled();
      await userEvent.click(live);
      expect(screen.getByText(/anyone signed in can watch a live match from the bracket/)).toBeInTheDocument();
      expect(screen.getByRole("slider", { name: "Number of boards" })).toBeInTheDocument();
      await toPlayers();
      await addPlayers("Ann", "Bob", "Cat", "Dan");
      await click("Create Tournament");

      await waitFor(() => expect(api.tournaments).toHaveLength(2));
      expect(api.requests.at(-1)?.body).toMatchObject({ scoring: { startingScore: 501, boardCount: 4, liveViewing: true } });
    });

    it("sends no live viewing for Draw and scoring, once it has been chosen instead", async () => {
      await renderWizard();
      await userEvent.click(await screen.findByRole("tab", { name: "Draw, scoring & live viewing" }));
      await userEvent.click(screen.getByRole("tab", { name: "Draw and scoring" }));
      await toPlayers();
      await addPlayers("Ann", "Bob", "Cat", "Dan");
      await click("Create Tournament");

      await waitFor(() => expect(api.tournaments).toHaveLength(2));
      expect((api.requests.at(-1)?.body as { scoring: object }).scoring).toEqual({ startingScore: 501, boardCount: 4 });
    });

    it("uses a saved venue's own name however it was typed", async () => {
      await renderWizard();
      await waitFor(() => expect(venueBox()).toHaveAttribute("placeholder", "Where is it being played?"));
      await toPlayers("the rose and crown");
      await addPlayers("Ann", "Bob", "Cat", "Dan");

      await click("Create Tournament");

      await waitFor(() => expect(api.tournaments).toHaveLength(2));
      expect(api.requests.find((request) => request.method === "POST" && request.path === "/tournaments")!.body).toMatchObject({
        venueName: "The Rose & Crown",
        format: { kind: "fixed", bestOf: 5 },
      });
    });

    it("can be tried again after a failure, with the same tournament ID", async () => {
      const { onCreated } = await renderWizard();
      await toPlayers();
      await addPlayers("Ann", "Bob", "Cat", "Dan");
      api.fail("POST", /^\/tournaments$/, "network");

      await click("Create Tournament");

      await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Create the Tournament" })]));
      expect(screen.getByRole("button", { name: "Create Tournament" })).toBeEnabled();
      await click("Create Tournament");
      await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
      const ids = api.requests.filter((request) => request.method === "POST" && request.path === "/tournaments").map((request) => (request.body as { tournamentId: string }).tournamentId);
      expect(ids[0]).toBe(ids[1]);
    });

    it("can't be asked for twice while it's being made", async () => {
      await renderWizard();
      await toPlayers();
      await addPlayers("Ann", "Bob", "Cat", "Dan");
      const release = api.hold("POST", /^\/tournaments$/);

      await click("Create Tournament");

      expect(screen.getByRole("button", { name: "Creating…" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
      release();
    });
  });

  describe("groups, then a knockout (group-tournaments, D1-D5, D32)", () => {
    const EIGHT = ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"];
    const choose = (name: string) => userEvent.click(screen.getByRole("radio", { name }));
    const paste = async (...names: string[]) => {
      act(() => playerBox().focus());
      await userEvent.paste(names.join("\n"));
    };
    const press = async (slider: string, keys: string) => {
      act(() => screen.getByRole("slider", { name: slider }).focus());
      await userEvent.keyboard(keys);
    };
    const many = (count: number) => Array.from({ length: count }, (_, i) => `Player ${i + 1}`);
    const sent = () => api.requests.find((request) => request.method === "POST" && request.path === "/tournaments")!.body;

    it("asks for what it needs instead of the scoring, in 4 steps", async () => {
      await renderWizard();
      expect(screen.getByRole("radio", { name: "Knockout" })).toBeChecked();
      await choose("Groups, then knockout");

      expect(screen.getByText(/^Step 2 of 4/)).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Scoring" })).toBeNull();
      expect(screen.queryByText("Tournaments are visible to all Dartsy players.")).toBeNull();
      expect(screen.getAllByRole("slider").map((slider) => [slider.getAttribute("aria-label"), slider.getAttribute("aria-valuenow")])).toEqual([
        ["Maximum players", "24"],
        ["Group matches: best of", "3"],
        ["Knockout matches: best of", "5"],
      ]);
      expect(screen.getByRole("switch", { name: "Anyone with the link can view" })).toBeChecked();
      await userEvent.click(screen.getByRole("switch", { name: "Keep format throughout the knockout" }));
      expect(screen.getByText("Earlier rounds apply if 16 players go through, quarter-finals if 8 or more do.")).toBeInTheDocument();

      await choose("Knockout");
      expect(screen.getByText(/^Step 2 of 3/)).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Scoring" })).toBeInTheDocument();
    });

    it("sends what's chosen, the defaults if nothing is", async () => {
      const { onCreated } = await renderWizard();
      await choose("Groups, then knockout");
      await toPlayers();
      expect(screen.getByText(/^Players' names will be public/)).toBeInTheDocument();
      await paste(...EIGHT.slice(0, 7));
      expect(screen.getByText(/^7 players, of up to 24\. The draw needs at least 8\./)).toBeInTheDocument();
      await paste("Hal\n");
      await click("Next");
      expect(screen.getByText("Step 4 of 4: Groups")).toBeInTheDocument();
      expect(screen.getByText("8 players: 2 groups of 4. 2 boards, 6 matches on each. The top 2 in each group go through to the semi-finals.")).toBeInTheDocument();
      await click("Create Tournament");

      await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
      expect(sent()).toEqual({
        tournamentId: expect.any(String),
        name: expect.any(String),
        venueName: "The Bell",
        startsAt: expect.any(String),
        format: { kind: "fixed", bestOf: 5 },
        players: EIGHT,
        isRegistrationOpen: true,
        code: TOURNAMENT_CODE,
        groupStage: { maxPlayers: 24, groupCount: 2, advancing: 2, bestOf: 3, startingScore: 501 },
        isPublic: true,
      });
      expect(onCreated.mock.calls[0]![0]).toMatchObject({ status: "upcoming", isPublic: true, scoring: { boardCount: 2, liveViewing: true } });
    });

    it("works the groups out from the maximum with fewer than 8 players", async () => {
      await renderWizard();
      await choose("Groups, then knockout");
      await toPlayers();
      await paste("Ann\nBob");
      await click("Next");
      expect(screen.getByText(/^24 players: 4 groups of 6\./)).toBeInTheDocument();
      expect(screen.getByText(/^That's if it's full\. Once 8 players are confirmed/)).toBeInTheDocument();
      await click("Create Tournament");
      await waitFor(() => expect(api.tournaments).toHaveLength(2));
      expect(sent()).toMatchObject({ players: ["Ann", "Bob"], groupStage: { maxPlayers: 24, groupCount: 4 } });
      expect(sent()).not.toHaveProperty("maxPlayers");
    });

    it("sends every choice made", async () => {
      await renderWizard();
      // Chosen for a knockout, then left behind.
      await userEvent.click(screen.getByRole("tab", { name: "Draw and scoring" }));
      await choose("Groups, then knockout");
      await press("Maximum players", "{ArrowRight}");
      await press("Group matches: best of", "{ArrowRight}");
      await press("Knockout matches: best of", "{ArrowRight}");
      await userEvent.click(screen.getByRole("tab", { name: "301" }));
      await userEvent.click(screen.getByRole("switch", { name: "Anyone with the link can view" }));
      expect(screen.getByRole("switch", { name: "Anyone with the link can view" })).toHaveAccessibleDescription(/^Only signed-in Dartsy players can see it/);
      await toPlayers();
      expect(screen.queryByText(/^Players' names will be public/)).toBeNull();
      await paste(...many(24));
      await click("Next");
      const options = (label: string) => within(screen.getByRole("tablist", { name: label })).getAllByRole("tab").map((tab) => tab.textContent);
      expect(options("Number of groups")).toEqual(["4", "8"]);
      expect(options("Go through from each group")).toEqual(["1", "2", "4"]);
      await userEvent.click(screen.getByRole("tab", { name: "8" }));
      expect(options("Go through from each group")).toEqual(["1", "2"]);
      await userEvent.click(screen.getByRole("tab", { name: "1" }));
      expect(screen.getByText(/^24 players: 8 groups of 3\. 8 boards, 3 matches on each\. The winner/)).toBeInTheDocument();
      await click("Create Tournament");

      await waitFor(() => expect(api.tournaments).toHaveLength(2));
      expect(sent()).toMatchObject({
        format: { kind: "fixed", bestOf: 7 },
        groupStage: { maxPlayers: 25, groupCount: 8, advancing: 1, bestOf: 5, startingScore: 301 },
        isPublic: false,
      });
      expect(sent()).not.toHaveProperty("scoring");
    });

    it("moves to the default, and says so, if the players no longer fit what was chosen", async () => {
      await renderWizard();
      await choose("Groups, then knockout");
      await toPlayers();
      await paste(...many(24));
      await click("Next");
      await userEvent.click(screen.getByRole("tab", { name: "8" }));
      expect(screen.queryByText(/doesn't fit/)).toBeNull();
      await click("Back");
      await click("Remove Player 1");
      await click("Next");

      expect(screen.getByText("What you chose before doesn't fit 23 players, so the groups have changed.")).toBeInTheDocument();
      expect(screen.getByText(/^23 players: 3 groups of 6 and 1 of 5\./)).toBeInTheDocument();
      await userEvent.click(screen.getByRole("tab", { name: "1" }));
      expect(screen.queryByText(/doesn't fit/)).toBeNull();
    });

    it("takes no more than the maximum, and says so if it's lowered below those entered", async () => {
      await renderWizard();
      await choose("Groups, then knockout");
      await toPlayers();
      await paste(...many(25));
      expect(screen.getByText("This tournament can have at most 24 players")).toBeInTheDocument();
      expect(players()).toHaveLength(24);
      await click("Back");
      await press("Maximum players", "{ArrowLeft}{ArrowLeft}");
      await click("Next");
      expect(screen.getByText("That's 2 too many. Remove some players, or raise the maximum.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    });
  });

  it("still takes a venue when the saved venues can't be loaded", async () => {
    api.fail("GET", /^\/venues$/, 500);
    await renderWizard();

    await waitFor(() => expect(venueBox()).toHaveAttribute("placeholder", "Where is it being played?"));
    await toPlayers();
    expect(playerBox()).toBeInTheDocument();
  });
});
