import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LeagueWizard from "@/components/league-wizard";
import { api, fakeLeague, resetFakes, toasts } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);

beforeEach(resetFakes);

function renderWizard() {
  const onCreated = vi.fn();
  const onCancel = vi.fn();
  render(<LeagueWizard onCreated={onCreated} onCancel={onCancel} />);
  return { onCreated, onCancel };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => userEvent.click(button(name));
const box = (name: string | RegExp) => screen.getByRole("textbox", { name });
const teams = (division: number) =>
  within(screen.getByRole("list", { name: `Division ${division}'s teams` })).getAllByRole("listitem").map((item) => item.textContent);
const checks = () => api.requests.filter(({ path }) => path.startsWith("/league-addresses/")).map(({ path }) => path.split("/").at(-1));

/** Fills in step 1, and goes on. */
async function toTeams(name = "Eastwick Darts", divisions = 1) {
  await userEvent.type(box("League name"), name);
  await userEvent.click(screen.getByRole("tab", { name: String(divisions) }));
  await click("Next");
  await screen.findByText("Step 2 of 3: Teams");
}

const paste = (...names: string[]) => fireEvent.paste(box("Team name"), { clipboardData: { getData: () => names.join("\n") } });

describe("LeagueWizard", () => {
  describe("step 1", () => {
    it("suggests an address from the name, and says it's free a moment after typing stops", async () => {
      renderWizard();
      expect(button("Next")).toBeDisabled();
      expect(box("Web address")).toBeValid();

      await userEvent.type(box("League name"), "Café Darts");

      expect(box("Web address")).toHaveValue("cafe-darts");
      expect(await screen.findByText("That address is free")).toBeInTheDocument();
      // Not once for each letter.
      expect(checks()).toEqual(["cafe-darts"]);
      expect(button("Next")).toBeEnabled();
    });

    it("keeps an address that's typed as the name changes, and says what's wrong with one", async () => {
      renderWizard();
      await userEvent.type(box("Web address"), "EW");
      expect(screen.getByText("Use at least 3 letters or digits")).toBeInTheDocument();
      expect(box("Web address")).toBeInvalid();

      await userEvent.type(box("Web address"), "DL");
      await userEvent.type(box("League name"), "Eastwick");

      expect(box("Web address")).toHaveValue("ewdl");
      expect(box("Web address")).toBeValid();
    });

    it("doesn't go on with an address that's taken", async () => {
      api.leagues = [fakeLeague({ address: "eastwick" })];
      renderWizard();
      await userEvent.type(box("League name"), "Eastwick");

      // Before it's been checked: Next checks it.
      await click("Next");

      expect(await screen.findByText("That address is taken")).toBeInTheDocument();
      expect(button("Next")).toBeDisabled();
      expect(screen.getByText("Step 1 of 3: Name and divisions")).toBeInTheDocument();
      await userEvent.type(box("Web address"), "-2");
      expect(button("Next")).toBeEnabled();
    });

    it("asks to try again if the address can't be checked", async () => {
      renderWizard();
      await userEvent.type(box("League name"), "Eastwick");
      api.fail("GET", /league-addresses/, "network");
      await click("Next");

      await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Check the Address" })]));
      await click("Next");
      expect(await screen.findByText("Step 2 of 3: Teams")).toBeInTheDocument();
    });

    it("says who can see it", async () => {
      renderWizard();
      expect(screen.getByRole("switch", { name: "Anyone with the link can view" })).toBeChecked();
      expect(
        screen.getByText("Anyone can see this league, including players' names. Turn this off to show it only to signed-in Dartsy players."),
      ).toBeInTheDocument();

      await userEvent.click(screen.getByRole("switch"));
      expect(screen.getByText("Only signed-in Dartsy players can see this league.")).toBeInTheDocument();
    });

    it("says nothing if it can't be checked while typing: Next asks again", async () => {
      renderWizard();
      api.fail("GET", /league-addresses/, 500);
      await userEvent.type(box("League name"), "Eastwick");
      await waitFor(() => expect(checks()).toHaveLength(1));

      expect(toasts).toEqual([]);
      await click("Next");
      expect(await screen.findByText("Step 2 of 3: Teams")).toBeInTheDocument();
    });

    it("can be cancelled", async () => {
      const { onCancel } = renderWizard();
      await click("Cancel");
      expect(onCancel).toHaveBeenCalledOnce();
    });
  });

  describe("step 2", () => {
    it("takes each division's teams, one at a time or pasted, and needs two in each", async () => {
      renderWizard();
      await toTeams("Eastwick", 2);
      expect(screen.getByText("Division 1 needs at least 2 teams")).toBeInTheDocument();

      await userEvent.type(box("Team name"), "Anchor{Enter}Bell{Enter}");
      expect(teams(1)).toEqual(["Anchor", "Bell"]);
      expect(screen.getByText("Division 2 needs at least 2 teams")).toBeInTheDocument();
      expect(button("Next")).toBeDisabled();

      await userEvent.click(screen.getByRole("tab", { name: /Division\s2/ }));
      paste("Crown", "bell", "Dolphin");
      expect(teams(2)).toEqual(["Crown", "Dolphin"]);
      expect(screen.getByText("bell is already in Division 1")).toBeInTheDocument();
      expect(button("Next")).toBeEnabled();

      await click("Remove Crown");
      expect(teams(2)).toEqual(["Dolphin"]);
      expect(button("Next")).toBeDisabled();
    });

    it("shows four divisions or more by number, to fit a phone", async () => {
      renderWizard();
      await toTeams("Eastwick", 4);

      const tabs = screen.getAllByRole("tab");
      expect(tabs.map((tab) => tab.textContent!.replace("\u00a0", " "))).toEqual(["Division 1", "Division 2", "Division 3", "Division 4"]);
      expect(within(tabs[3]!).getByText(/Division/)).toHaveClass("sr-only");
    });

    it("moves a team up or down a division", async () => {
      renderWizard();
      await toTeams("Eastwick", 2);
      paste("Anchor", "Bell", "Crown");
      expect(screen.queryByRole("button", { name: /up to/ })).not.toBeInTheDocument();
      await click("Move Bell down to Division 2");
      expect(teams(1)).toEqual(["Anchor", "Crown"]);
      expect(screen.getByText(/Bell moved to Division 2/)).toBeInTheDocument();

      await userEvent.click(screen.getByRole("tab", { name: /Division\s2/ }));
      expect(teams(2)).toEqual(["Bell"]);
      await click("Move Bell up to Division 1");
      await userEvent.click(screen.getByRole("tab", { name: /Division\s1/ }));
      expect(teams(1)).toEqual(["Anchor", "Crown", "Bell"]);
    });

    it("keeps everything when going back, even with fewer divisions for a while", async () => {
      renderWizard();
      await toTeams("Eastwick", 2);
      paste("Anchor", "Bell");
      await userEvent.click(screen.getByRole("tab", { name: /Division\s2/ }));
      paste("Crown", "Dolphin");

      await click("Back");
      expect(box("League name")).toHaveValue("Eastwick");
      await userEvent.click(screen.getByRole("tab", { name: "1" }));
      await click("Next");
      expect(teams(1)).toEqual(["Anchor", "Bell"]);
      expect(screen.queryByRole("tab")).not.toBeInTheDocument();
      await click("Back");
      await userEvent.click(screen.getByRole("tab", { name: "2" }));
      await click("Next");
      await userEvent.click(screen.getByRole("tab", { name: /Division\s2/ }));
      expect(teams(2)).toEqual(["Crown", "Dolphin"]);
    });
  });

  describe("step 3", () => {
    async function toRules() {
      await toTeams();
      paste("Anchor", "Bell");
      await click("Next");
    }
    const press = async (keys: string) => {
      act(() => screen.getByRole("slider", { name: "Best of" }).focus());
      await userEvent.keyboard(keys);
    };

    it("creates the league, and hands it over", async () => {
      const { onCreated } = renderWizard();
      await userEvent.type(box(/^Description/), "Mondays{Enter}8pm ");
      await toRules();
      expect(screen.getByText("First to 7. A 6–6 draw is possible.")).toBeInTheDocument();
      await click("One point more for a draw");
      await click("One point fewer for a win");
      await click("One point fewer for a win");
      // A draw is never worth more than a win.
      expect(screen.getByText("Draw:").parentElement).toHaveTextContent("Draw: 1");
      expect(button("One point more for a draw")).toBeDisabled();
      expect(button("One point fewer for a win")).toBeDisabled();
      await click("Create League");

      await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
      const { body } = api.requests.find(({ method }) => method === "POST")!;
      expect(body).toEqual({
        leagueId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        name: "Eastwick Darts",
        description: "Mondays\n8pm",
        address: "eastwick-darts",
        isPublic: true,
        divisions: [["Anchor", "Bell"]],
        rules: { bestOf: 12, win: 1, draw: 1 },
      });
      expect(onCreated.mock.calls[0]![0]).toMatchObject({ leagueId: api.leagues[0]!.leagueId, name: "Eastwick Darts" });
    });

    it("has no points for a draw with an odd best of", async () => {
      renderWizard();
      await toRules();
      await press("{ArrowRight}");

      expect(screen.getByText("First to 7. No draws.")).toBeInTheDocument();
      expect(screen.queryByText("Draw:")).not.toBeInTheDocument();
      await click("Create League");
      await waitFor(() => expect(api.leagues[0]?.setup.rules).toEqual({ bestOf: 13, win: 3, draw: null }));
    });

    it("can be tried again if the address can't be checked again either", async () => {
      const { onCreated } = renderWizard();
      await toRules();
      api.fail("POST", /^\/leagues$/, 409);
      api.fail("GET", /league-addresses/, 500);
      await click("Create League");
      await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "Couldn't Create the League" })]));
      await click("Create League");
      await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    });

    it("goes back for another address if it's just been taken, keeping the rest", async () => {
      const { onCreated } = renderWizard();
      await toRules();
      api.leagues = [fakeLeague({ address: "eastwick-darts" })];
      await click("Create League");

      expect(await screen.findByText("That address is taken")).toBeInTheDocument();
      expect(toasts).toEqual([expect.objectContaining({ title: "That Address Has Just Been Taken" })]);
      await userEvent.clear(box("Web address"));
      await userEvent.type(box("Web address"), "ewdl");
      await click("Next");
      await screen.findByText("Step 2 of 3: Teams");
      await click("Next");
      await click("Create League");
      await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
      expect(api.leagues[1]).toMatchObject({ address: "ewdl", name: "Eastwick Darts" });
    });

    it("can be tried again if it fails, making one league", async () => {
      const { onCreated } = renderWizard();
      await toRules();
      for (const fault of [500, 409] as const) {
        api.fail("POST", /^\/leagues$/, fault);
        await click("Create League");
        await waitFor(() => expect(button("Create League")).toBeEnabled());
      }
      expect(toasts.map(({ title }) => title)).toEqual(["Couldn't Create the League", "Couldn't Create the League"]);
      await click("Create League");

      await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
      const ids = api.requests.filter(({ method }) => method === "POST").map(({ body }) => (body as { leagueId: string }).leagueId);
      expect(new Set(ids).size).toBe(1);
    });
  });
});
