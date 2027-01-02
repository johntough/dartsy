import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dateLimits } from "@/lib/tournament-time";
import { RETURN_TO_KEY } from "@/lib/return-to";
import { App } from "@/test/app";
import {
  amplifyAuthModule,
  api,
  fakeTournament,
  historyMatch,
  resetFakes,
  roundTheBoardHistoryGame,
  router,
  session,
  toasts,
} from "@/test/fakes";
import { TOURNAMENT_CODE } from "@/test/fake-match-engine";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule);

/*
 * The app as a user sees it: its screens, at their routes, with the real hooks and components, against the fake
 * match-engine and a fake router (test/app.tsx). The hooks' own tests cover the rules and failure cases; these check
 * that the screens are wired to them and to each other.
 */

beforeEach(() => {
  resetFakes();
});

const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
/** The first of the buttons with this name: a history screen has a Back at the top and another at the bottom. */
const clickFirst = (name: string) => userEvent.click(screen.getAllByRole("button", { name })[0]!);
const bar = () => screen.getByRole("navigation", { name: "Sections" });
/** Taps a tab in the bottom bar. */
const tab = (name: string) => userEvent.click(within(bar()).getByRole("link", { name }));
const currentTab = () => within(bar()).getByRole("link", { current: "page" }).textContent;

/** Opens the app at a path, as a link or a refresh would. */
function openApp(path = "/") {
  router.reset(path);
  render(<App />);
}

async function signedInHome() {
  openApp();
  await screen.findByRole("button", { name: "New Match" });
}

/** Sets up a best-of-1 match from Play. */
async function startMatch(opponent: "The bot" | "Someone here", startingScore = "301") {
  await click("New Match");
  await click(new RegExp(`^${opponent}`));
  await click("Next");
  await userEvent.click(screen.getByRole("tab", { name: startingScore }));
  await click("Next");
  act(() => screen.getByRole("slider").focus());
  await userEvent.keyboard("{Home}");
  await click("Start Game");
  await screen.findByRole("button", { name: "Enter score" });
  expect(router.history).toEqual(["/", "/match"]);
}

/** Types a score on the keypad and enters it. */
async function enter(score: number) {
  for (const digit of String(score)) await click(digit);
  await click("Enter score");
}

const legsWon = (name: string) => screen.getByLabelText(new RegExp(`^${name} legs won:`)).textContent;

describe("the app", () => {
  it("says what Dartsy offers to anyone signed out, and starts sign-in", async () => {
    session.token = undefined;
    openApp();

    // Both are on the page until it's known who's signed in: which one shows is globals.css's (e2e/search.spec.ts).
    expect(screen.getByRole("status", { name: "Opening Dartsy" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 1, name: "Play darts. Run tournaments. Manage leagues." })).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Opening Dartsy" })).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.getByRole("link", { name: "Ask for a code" })).toHaveAttribute("href", "mailto:info@dartsy.co.uk?subject=A%20code%20for%20Dartsy");
    expect(screen.getByRole("link", { name: "Contact us" })).toHaveAttribute("href", "mailto:info@dartsy.co.uk");
    expect(screen.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "Terms of service" })).toHaveAttribute("href", "/terms");
    await click("Log in with Google");
    await click("Log in");

    expect(amplifyAuthModule.signInWithRedirect).toHaveBeenCalledTimes(2);
  });

  it("plays a local match to the end: scores, a bust, the checkout, the winner, the stats, then Play", async () => {
    await signedInHome();
    await startMatch("Someone here");

    expect(screen.getByText(/^Best of/)).toHaveTextContent("Best of1");
    await enter(180);
    expect(screen.getByText("121")).toBeInTheDocument();
    await enter(60);
    await enter(122); // leaves -1: bust
    // From 121 a dart may have been at the bull (T20, S11): asked, and one missed.
    const doubles = await screen.findByRole("alertdialog", { name: "Darts at a double" });
    expect(within(doubles).getByText("How many darts missed at a double?")).toBeInTheDocument();
    await userEvent.click(within(doubles).getByRole("button", { name: "1" }));
    await enter(60);

    await enter(121);
    const dialog = await screen.findByRole("alertdialog", { name: "Checkout Successful!" });
    await userEvent.click(within(dialog).getByRole("button", { name: "3 Darts" }));

    const winner = await screen.findByRole("alertdialog", { name: "Match won by Alice!" });
    expect(legsWon("Alice")).toBe("1");
    await waitFor(() => expect(api.matches.get("m1")?.matchStatus).toBe("COMPLETED"));
    await userEvent.click(within(winner).getByRole("button", { name: "View Match Stats" }));

    expect(screen.getByText("Match Statistics")).toBeInTheDocument();
    expect(screen.getByText("Best leg (darts)").parentElement).toHaveTextContent("9");
    // The bull missed, then the 121 checkout's one dart at a double; Bob had none.
    expect(screen.getByText("Checkout %").parentElement).toHaveTextContent("50.0% (1/2)-");
    await click("Back to Home");
    expect(screen.getByRole("button", { name: "New Match" })).toBeInTheDocument();
    expect(router.history).toEqual(["/"]);
    expect(screen.queryByRole("button", { name: /^Resume Match/ })).toBeNull();
  });

  it("stays on the setup when the match can't be made, to try again", async () => {
    api.fail("POST", /configure/, 500);
    await signedInHome();

    await click("New Match");
    await click(/^Someone here/);
    await click("Next");
    await click("Next");
    await click("Start Game");

    await waitFor(() => expect(api.requests.some((r) => r.path.endsWith("configure"))).toBe(true));
    expect(router.history).toEqual(["/", "/new-match"]);
    expect(screen.getByRole("button", { name: "Start Game" })).toBeInTheDocument();
  });

  it.each(["/stats", "/practice", "/match", "/tournaments"])("asks to log in at %s when signed out", async (path) => {
    session.token = undefined;
    openApp(path);

    expect(await screen.findByText("Please log in to start playing.")).toBeInTheDocument();
    expect(api.requests).toEqual([]);
    expect(router.location).toBe(path);
  });

  it("goes back to Play when setting up a match is cancelled", async () => {
    await signedInHome();
    await click("New Match");
    expect(screen.queryByRole("navigation")).toBeNull();

    await click("Cancel");

    expect(router.history).toEqual(["/"]);
    expect(screen.getByRole("button", { name: "New Match" })).toBeInTheDocument();
    expect(api.requests.some((r) => r.path.endsWith("configure"))).toBe(false);
  });

  it("moves the focus to each new screen's heading, and to a wizard's step", async () => {
    await signedInHome();
    // Not as the app opens.
    expect(document.body).toHaveFocus();
    await click("New Match");
    expect(screen.getByRole("heading", { level: 1, name: "New Match" })).toHaveFocus();
    await click(/^Someone here/);
    expect(screen.getByText("Step 2 of 4: Players")).toHaveFocus();
    await click("Next");
    expect(screen.getByText("Step 3 of 4: Starting score")).toHaveFocus();
    await click("Next");
    await click("Start Game");
    expect(await screen.findByRole("heading", { level: 1, name: /^Alice v / })).toHaveFocus();
  });

  it("corrects a visit by selecting it in the history", async () => {
    await signedInHome();
    await startMatch("Someone here");
    await enter(100);

    await click("Correct Alice's score of 100 at 3 darts");
    await enter(140);

    expect(screen.getByText("161")).toBeInTheDocument();
  });

  it("chooses who throws first before the first visit, asking first", async () => {
    await signedInHome();
    await startMatch("Someone here");
    const panel = (name: string) => screen.getByRole("button", { name: `Make ${name} throw first` }).parentElement;
    expect(screen.queryByRole("button", { name: "Make Alice throw first" })).toBeNull();

    await click("Make Player 2 throw first");
    let dialog = await screen.findByRole("alertdialog", { name: "Game on!", description: "Player 2 to throw first" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(panel("Player 2")).not.toHaveAttribute("aria-current");

    await click("Make Player 2 throw first");
    dialog = await screen.findByRole("alertdialog", { name: "Game on!", description: "Player 2 to throw first" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(panel("Alice")).not.toHaveAttribute("aria-current");
    const player2Panel = screen.getByLabelText("Throws first this leg").closest("[aria-current]");
    expect(player2Panel).toHaveTextContent("Player 2");

    await enter(60);
    expect(screen.queryByRole("button", { name: /throw first$/ })).toBeNull();
  });

  it("lets the bot throw first", { timeout: 10_000 }, async () => {
    await signedInHome();
    await startMatch("The bot", "501");

    await click(/^Make Bot .* throw first$/);
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirm" }));

    expect(screen.getByText("Throwing…")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Throwing…")).toBeNull(), { timeout: 4000 });
    expect(screen.queryByRole("button", { name: /throw first$/ })).toBeNull();
  });

  it("plays against a bot, which throws its own visits", { timeout: 10_000 }, async () => {
    await signedInHome();
    await startMatch("The bot", "501");
    expect(screen.getByLabelText("Bot")).toBeInTheDocument();

    await enter(60);

    expect(screen.getByText("Throwing…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1" })).toBeDisabled();
    // The bot's turn takes a second; allow for a slow CI runner.
    await waitFor(() => expect(screen.queryByText("Throwing…")).toBeNull(), { timeout: 4000 });
    expect(screen.getByRole("button", { name: "1" })).toBeEnabled();

    // The match stats name the players, with no flag or icon: the bot's name says it's one.
    await click("Menu");
    await click("Match Stats");
    expect(screen.getByText("Match Statistics")).toBeInTheDocument();
    expect(screen.getByText("Bot (Level 3)", { selector: "p" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Bot")).toBeNull();
    expect(screen.queryByText("🇬🇧")).toBeNull();
  });

  it("opens the match stats and averages from the match menu, and ends the match", async () => {
    await signedInHome();
    await startMatch("Someone here");
    await enter(180);

    await click("Menu");
    await userEvent.click(screen.getByRole("switch", { name: "Show averages" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.getByText("Avg 180.0 · Leg 180.0")).toBeInTheDocument();

    await click("Menu");
    await click("Match Stats");
    expect(screen.getByText("Match Statistics")).toBeInTheDocument();
    expect(screen.queryByLabelText("Bot")).toBeNull();
    await click("Back to Game");

    await click("Menu");
    await click("End Game");
    await click("End game");
    expect(screen.getByRole("button", { name: "New Match" })).toBeInTheDocument();
    expect(router.history).toEqual(["/"]);
  });

  it("keeps a match while away from it: Play offers it to resume", async () => {
    await signedInHome();
    await startMatch("Someone here");
    await enter(100);

    act(() => router.back());
    await click("Resume Match Alice v Player 2 301 · Best of 1 · Legs 0–0 · 201 to 301");

    expect(router.location).toBe("/match");
    expect(screen.getByText("201")).toBeInTheDocument();
  });

  it("offers a won match's stats from Play until it's left", async () => {
    await signedInHome();
    await startMatch("Someone here");
    await enter(180);
    await enter(0);
    await enter(121);
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "3 Darts" }));
    await screen.findByRole("alertdialog", { name: "Match won by Alice!" });

    act(() => router.back());
    await click("See the Match Stats Alice v Player 2 Won by Alice, 1–0");
    const winner = await screen.findByRole("alertdialog", { name: "Match won by Alice!" });
    await userEvent.click(within(winner).getByRole("button", { name: "View Match Stats" }));

    expect(screen.getByText("Match Statistics")).toBeInTheDocument();
    await click("Back to Home");
    expect(router.history).toEqual(["/"]);
    expect(screen.queryByRole("button", { name: /^See the Match Stats/ })).toBeNull();
  });

  it("waits for the stored match on a refresh, and shows it", async () => {
    await signedInHome();
    await startMatch("Someone here");
    await enter(100);
    cleanup();

    openApp("/match");

    expect(await screen.findByText("201")).toBeInTheDocument();
    expect(router.location).toBe("/match");
  });

  it("goes to Play from the match's page when there's no match", async () => {
    openApp("/match");

    expect(await screen.findByRole("button", { name: "New Match" })).toBeInTheDocument();
    expect(router.history).toEqual(["/"]);
  });

  it("edits the profile with the device's keyboard and the country list, and saves it trimmed", async () => {
    await signedInHome();

    await click(/Edit profile$/);
    expect(screen.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "Terms of service" })).toHaveAttribute("href", "/terms");
    const name = screen.getByLabelText("Player Name");
    expect(name).not.toHaveAttribute("inputmode");
    await userEvent.type(name, "{Backspace}{Backspace}x ");
    expect(name).toHaveValue("Alix ");
    await userEvent.click(screen.getByRole("combobox", { name: "Location" }));
    await userEvent.click(await screen.findByRole("option", { name: "🇮🇪 Ireland" }));
    expect(router.location).toBe("/profile");
    await click("Save Profile");

    await waitFor(() => expect(api.user).toMatchObject({ name: "Alix", location: "IE" }));
    expect(await screen.findByRole("button", { name: "Alix, Edit profile" })).toBeInTheDocument();
    expect(router.history).toEqual(["/"]);
  });

  it("turns tournament emails off and on straight away, without saving the rest of the profile", async () => {
    await signedInHome();
    await click(/Edit profile$/);
    await userEvent.type(screen.getByLabelText("Player Name"), "x");
    const emails = () => screen.getByRole("switch", { name: "Tournament emails" });
    expect(emails()).toBeChecked();
    expect(emails()).toHaveAccessibleDescription(/^When you register, get a place from the reserve list, or are taken off\./);

    await userEvent.click(emails());
    await waitFor(() => expect(emails()).not.toBeChecked());
    expect(api.user).toMatchObject({ name: "Alice", tournamentEmails: false });
    expect(screen.getByLabelText("Player Name")).toHaveValue("Alicex");

    api.fail("PUT", /^\/user\/me\/tournamentEmails$/, 500);
    await userEvent.click(emails());
    await waitFor(() => expect(toasts).toContainEqual(expect.objectContaining({ title: "Couldn't Change Tournament Emails" })));
    expect(emails()).not.toBeChecked();
    expect(emails()).toBeEnabled();
  });

  // The clear button is inside the form: it used to submit it, saving the old name and leaving the page.
  it("clears the name without saving, and goes back", async () => {
    await signedInHome();
    await click(/Edit profile$/);

    await click("Clear player name");
    expect(screen.getByLabelText("Player Name")).toHaveValue("");
    expect(screen.getByLabelText("Player Name")).toHaveFocus();
    // Nothing to save until the name has something other than spaces in it; Enter doesn't save it either.
    await userEvent.type(screen.getByLabelText("Player Name"), "  {Enter}");
    expect(screen.getByRole("button", { name: "Save Profile" })).toBeDisabled();
    await click("Back");

    expect(api.requests.some((r) => r.path === "/user/me/profile")).toBe(false);
    expect(router.history).toEqual(["/"]);
  });

  it("deletes the account from the profile, once delete is typed", async () => {
    await signedInHome();
    await click(/Edit profile$/);
    await click("Delete Account");
    const dialog = within(await screen.findByRole("alertdialog", { name: "Delete Your Account?" }));
    const confirm = dialog.getByRole("button", { name: "Delete Account" });
    const typed = dialog.getByRole("textbox", { name: "To go ahead, type delete" });

    expect(confirm).toBeDisabled();
    await userEvent.type(typed, "delet{Enter}");
    expect(confirm).toBeDisabled();
    expect(api.requests.some((r) => r.method === "DELETE")).toBe(false);

    // Failed: it's still open, to try again.
    api.fail("DELETE", /^\/user\/me$/, 500);
    await userEvent.type(typed, "e");
    await userEvent.click(confirm);
    await waitFor(() => expect(toasts.at(-1)?.title).toBe("Couldn't Delete Your Account"));
    await waitFor(() => expect(confirm).toBeEnabled());

    await userEvent.click(confirm);
    expect(await screen.findByRole("heading", { name: "Welcome to Dartsy" })).toBeInTheDocument();
    expect(api.registered).toBe(false);
  });

  it("asks for delete to be typed again after Cancel", async () => {
    await signedInHome();
    await click(/Edit profile$/);
    await click("Delete Account");
    await userEvent.type(await screen.findByRole("textbox", { name: "To go ahead, type delete" }), "delete");
    await click("Cancel");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());

    await click("Delete Account");

    expect(await screen.findByRole("textbox", { name: "To go ahead, type delete" })).toHaveValue("");
    expect(api.registered).toBe(true);
  });

  it("turns dark mode on and off from the profile, straight away and without saving the profile", async () => {
    await signedInHome();
    await click(/Edit profile$/);

    const dark = screen.getByRole("switch", { name: "Dark mode" });
    expect(dark).not.toHaveAccessibleDescription();
    expect(dark).not.toBeChecked();
    await userEvent.click(dark);
    expect(dark).toBeChecked();
    expect(document.documentElement).toHaveClass("dark");

    await userEvent.click(dark);
    expect(document.documentElement).not.toHaveClass("dark");
    expect(api.requests.some((r) => r.path === "/user/me/profile")).toBe(false);
    expect(router.location).toBe("/profile");
  });

  it("shows the logo, title and tagline on Play", async () => {
    await signedInHome();

    expect(screen.getByRole("heading", { level: 1, name: "Welcome to Dartsy" })).toBeInTheDocument();
    expect(screen.getByText("Play darts. Run tournaments. Manage leagues.")).toBeInTheDocument();
    expect(document.querySelector('img[src="/images/dart.png"]')).not.toBeNull();
  });

  it("shows three lifetime stats on Play, each opening the lifetime stats under Stats", async () => {
    Object.assign(api.lifetimeStats, { numberOfDartsThrown: 90, totalScore: 1500, doublesHit: 1, dartsAtDouble: 4, oneHundredEightyScores: 2 });
    await signedInHome();

    const tiles = within(screen.getByRole("region", { name: "Your stats" })).getAllByRole("button");
    await waitFor(() => expect(tiles.map((t) => t.textContent)).toEqual(["50.003-Dart Average", "25.0%Checkout %", "2180s"]));
    await userEvent.click(tiles[1]!);

    expect(router.location).toBe("/stats/lifetime");
    expect(currentTab()).toBe("Stats");
    expect(await screen.findByText("Doubles hit")).toBeInTheDocument();
  });

  it("opens Stats at its menu from the bar after a tile opened the lifetime stats, and Back", async () => {
    await signedInHome();
    const tiles = within(screen.getByRole("region", { name: "Your stats" })).getAllByRole("button");
    await userEvent.click(tiles[0]!);
    expect(await screen.findByText("Doubles hit")).toBeInTheDocument();
    await clickFirst("Back");
    expect(router.location).toBe("/");

    expect(within(bar()).getByRole("link", { name: "Stats" })).toHaveAttribute("href", "/stats");
    await tab("Stats");
    expect(router.location).toBe("/stats");
    expect(screen.getByRole("navigation", { name: "Stats" })).toBeInTheDocument();
  });

  it("shows dashes on Play's tiles for a new player", async () => {
    await signedInHome();
    await waitFor(() => expect(api.requests.some((r) => r.path.includes("lifetime"))).toBe(true));

    const tiles = within(screen.getByRole("region", { name: "Your stats" })).getAllByRole("button");
    expect(tiles.map((t) => t.textContent)).toEqual(["-3-Dart Average", "-Checkout %", "0180s"]);
  });

  it("offers the match history, each practice game's history and lifetime stats on the Stats tab", async () => {
    await signedInHome();

    await tab("Stats");

    // These six, in this order, and nothing else.
    const stats = within(screen.getByRole("navigation", { name: "Stats" }));
    expect(stats.getAllByRole("button")).toEqual(
      [/^Match History /, /^Round The Board History /, /^Bob's 27 History /, /^121 Finish History /, /^Cricket History /, /^Lifetime Stats /].map((name) => stats.getByRole("button", { name })),
    );
  });

  it("shows the lifetime stats from the Stats tab, and goes back to it", async () => {
    Object.assign(api.lifetimeStats, { gamesPlayed: 3, gamesWon: 1, highestCheckout: 121, bestLeg: 15, numberOfDartsThrown: 90, totalScore: 1500 });
    await signedInHome();
    await tab("Stats");

    await click(/^Lifetime Stats /);

    expect(router.location).toBe("/stats/lifetime");
    const row = (label: string) => screen.getByText(label).parentElement;
    expect(await screen.findByText("Won")).toBeInTheDocument();
    expect(row("Won")).toHaveTextContent("1 (33.3%)");
    expect(row("Highest checkout")).toHaveTextContent("121");
    expect(row("Average")).toHaveTextContent("50.00");
    await clickFirst("Back");
    expect(router.history).toEqual(["/", "/stats"]);
  });

  it("shows a spinner on the lifetime stats, opened afresh, until they load", async () => {
    Object.assign(api.lifetimeStats, { gamesPlayed: 3, gamesWon: 1 });
    const release = api.hold("GET", /\/lifetimeStats$/);
    // Asked for only once signed in: until then the welcome screen stands in for it.
    openApp("/stats/lifetime");

    expect(await screen.findByRole("status", { name: "Loading your stats" })).toBeInTheDocument();
    expect(api.requests.filter((r) => r.path === "/user/me/lifetimeStats")).toHaveLength(1);
    release();
    expect(await screen.findByText("Doubles hit")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Loading your stats" })).toBeNull();
    expect(currentTab()).toBe("Stats");
  });

  it("shows the match history from the Stats tab, and opens a match", async () => {
    api.history = [historyMatch("m1", "2026-12-10T18:30:00.000Z")];
    await signedInHome();
    await tab("Stats");

    await click(/^Match History /);

    expect(router.location).toBe("/stats/matches");
    expect(await screen.findByRole("list", { name: "Completed matches" })).toBeInTheDocument();
    await click(/vs Bob/);
    expect(await screen.findByRole("heading", { name: "Leg 3" })).toBeInTheDocument();
    await clickFirst("Back to History");
    await clickFirst("Back");
    expect(router.history).toEqual(["/", "/stats"]);
  });

  it("leaves a past match with the browser's own Back, as a phone's gesture does", async () => {
    api.history = [historyMatch("m1", "2026-12-10T18:30:00.000Z")];
    await signedInHome();
    await tab("Stats");
    await click(/^Match History /);
    await userEvent.click(await screen.findByRole("button", { name: /vs Bob/ }));
    await screen.findByRole("heading", { name: "Leg 3" });
    expect(router.history).toEqual(["/", "/stats", "/stats/matches", "/stats/matches?match=m1"]);

    act(() => router.back());

    expect(await screen.findByRole("list", { name: "Completed matches" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Leg 3" })).toBeNull();
  });

  it("opens the match selected last, and none once the history has been left", async () => {
    api.history = [historyMatch("m2", "2026-12-10T18:30:00.000Z"), historyMatch("m1", "2026-12-09T18:30:00.000Z")];
    openApp("/stats/matches");
    const rows = within(await screen.findByRole("list", { name: "Completed matches" })).getAllByRole("button");
    const releaseFirst = api.hold("GET", /m2$/);
    await userEvent.click(rows[0]!);
    const releaseSecond = api.hold("GET", /m1$/);
    await userEvent.click(rows[1]!);
    await act(async () => releaseFirst());
    expect(router.location).toBe("/stats/matches");

    await tab("Practice");
    await act(async () => releaseSecond());
    expect(router.location).toBe("/practice");
  });

  it("opens a past match again when its page is refreshed, and can try again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    api.history = [historyMatch("m1", "2026-12-10T18:30:00.000Z")];
    api.fail("GET", /m1$/, 500);
    openApp("/stats/matches?match=m1");

    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Leg 3" })).toBeInTheDocument();
    await clickFirst("Back to History");

    expect(await screen.findByRole("list", { name: "Completed matches" })).toBeInTheDocument();
    expect(router.history).toEqual(["/stats/matches"]);
  });

  it("shows the Round the Board history from the Stats tab, and opens a game", async () => {
    api.roundTheBoardHistory = [roundTheBoardHistoryGame("g1", "2026-12-10T18:30:00.000Z")];
    await signedInHome();
    await tab("Stats");

    await click(/^Round The Board History /);

    expect(router.location).toBe("/stats/round-the-board");
    await userEvent.click(await screen.findByRole("button", { name: /81 darts/ }));
    expect(await screen.findByRole("table", { name: "Darts and success rate at each double" })).toBeInTheDocument();
    await clickFirst("Back to History");
    await clickFirst("Back");
    expect(router.history).toEqual(["/", "/stats"]);
  });

  it("goes back to the start of a tab opened by a link, as there's nothing in the app to go back to", async () => {
    api.history = [historyMatch("m1", "2026-12-10T18:30:00.000Z")];
    openApp("/stats/matches");

    await screen.findByRole("list", { name: "Completed matches" });
    await clickFirst("Back");

    expect(router.history).toEqual(["/stats"]);
  });

  it("logs out", async () => {
    await signedInHome();

    await click("Logout");

    expect(await screen.findByRole("button", { name: "Log in with Google" })).toBeInTheDocument();
    expect(amplifyAuthModule.signOut).toHaveBeenCalled();
  });
});

describe("the bottom bar", () => {
  it("has Play, Practice, Tournaments, Leagues and Stats, as links to their routes, Play showing", async () => {
    await signedInHome();

    const links = within(bar()).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Play", "/"],
      ["Practice", "/practice"],
      ["Tournaments", "/tournaments"],
      ["Leagues", "/leagues"],
      ["Stats", "/stats"],
    ]);
    expect(currentTab()).toBe("Play");
  });

  it("opens each tab, adding it to the history so Back returns", async () => {
    await signedInHome();

    await tab("Practice");
    expect(screen.getByRole("button", { name: /^Start Round The Board/ })).toBeInTheDocument();
    await tab("Tournaments");
    expect(await screen.findByRole("heading", { name: "Tournaments" })).toBeInTheDocument();
    await tab("Stats");
    expect(currentTab()).toBe("Stats");

    expect(router.history).toEqual(["/", "/practice", "/tournaments", "/stats"]);
    act(() => router.back());
    expect(currentTab()).toBe("Tournaments");
  });

  it("returns to where a tab was, and to its start when it's tapped while showing", async () => {
    api.tournaments = [fakeTournament()];
    await signedInHome();
    await tab("Tournaments");
    await click(/^The Crown/);
    expect(router.location).toBe("/tournaments/venue?key=the-crown&name=The+Crown");

    await tab("Play");
    expect(within(bar()).getByRole("link", { name: "Tournaments" })).toHaveAttribute("href", router.history[2]);
    await tab("Tournaments");
    expect(await screen.findByRole("heading", { name: "The Crown" })).toBeInTheDocument();

    await tab("Tournaments");
    expect(router.location).toBe("/tournaments");
  });

  it("opens a venue's tournaments from a link without its name, showing its key until they load", async () => {
    api.tournaments = [fakeTournament()];
    openApp("/tournaments/venue?key=the-crown");

    expect(await screen.findByRole("heading", { name: "the-crown" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /^Friday Knockout/ })).toBeInTheDocument();
  });

  it("finds no tournaments at a venue link without a venue", async () => {
    openApp("/tournaments/venue");

    expect(await screen.findByRole("navigation", { name: "Sections" })).toBeInTheDocument();
    expect(currentTab()).toBe("Tournaments");
  });

  it("isn't on a full-screen task: the match, Round the Board, making a tournament, the profile", async () => {
    await signedInHome();

    for (const name of ["New Match", /Edit profile$/]) {
      await click(name);
      expect(screen.queryByRole("navigation")).toBeNull();
      act(() => router.back());
    }
    await tab("Tournaments");
    await click("Create");
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("leaves a link opened with a modifier key to the browser", async () => {
    await signedInHome();

    fireEvent.click(within(bar()).getByRole("link", { name: "Stats" }), { ctrlKey: true });

    expect(router.location).toBe("/");
  });
});

describe("Round the Board", () => {
  /** Opens Round the Board from the Practice tab. */
  async function openRoundTheBoard(name = /^Start Round The Board/) {
    await signedInHome();
    await tab("Practice");
    await click(name);
    await screen.findByRole("img", { name: /^Dartboard/ });
    expect(router.location).toBe("/practice/round-the-board");
    expect(screen.queryByRole("navigation")).toBeNull();
  }

  const target = () => screen.getByText(/^Double \d+$/).textContent;
  const stat = (name: string) => screen.getByText(name).nextElementSibling?.textContent;

  it("is on the Practice tab, and its history isn't: that's under Stats", async () => {
    await signedInHome();
    await tab("Practice");

    expect(screen.getByRole("button", { name: /^Start Round The Board/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Round The Board History" })).toBeNull();
  });

  it("is marked Resume on the Practice tab only while there's a game to go back to", async () => {
    await openRoundTheBoard();
    cleanup();
    await signedInHome();
    await tab("Practice");

    const resumed = screen.getByRole("button", { name: "Resume Round The Board Hit every double from 1 to 20, in order." });
    expect(resumed).toHaveTextContent(/Resume$/);
    const fresh = screen.getByRole("button", { name: "Start Bob's 27 Three darts at each double. Miss all three and lose points." });
    expect(fresh).not.toHaveTextContent(/Start$/);
  });

  it("shows the game so far from the menu, up to the double being thrown at, and goes back to it", async () => {
    await openRoundTheBoard();
    await click("Miss");
    await click("Miss");
    await click("Hit");
    await click("Hit");
    await click("Miss");

    await click("Menu");
    await click("Game History");

    expect(screen.getByText(/success rate$/, { selector: "p" })).toHaveTextContent("5 darts so far, 40.0% success rate");
    const rows = within(screen.getByRole("table", { name: "Darts and success rate at each double" })).getAllByRole("row");
    expect(rows.slice(1).map((row) => row.textContent)).toEqual(["D1333.3%", "D21100.0%", "D31Throwing"]);
    await click("Back to Game");

    expect(target()).toBe("Double 3");
    expect(stat("At this double:")).toBe("1");
  });

  it("goes round the board: misses, a hit, an undo, then every double to the result, saved", async () => {
    await openRoundTheBoard();
    expect(target()).toBe("Double 1");
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();

    await click("Miss");
    await click("Miss");
    await click("Hit");
    expect(target()).toBe("Double 2");
    expect(screen.getByRole("img", { name: "Dartboard: aiming at double 2" })).toBeInTheDocument();
    expect(stat("Darts:")).toBe("3");
    expect(stat("Hit:")).toBe("1/20");

    await click("Undo");
    expect(target()).toBe("Double 1");
    expect(stat("At this double:")).toBe("2");
    await click("Hit");

    for (let double = 2; double <= 20; double++) await click("Hit");

    expect(await screen.findByText("Round complete!")).toBeInTheDocument();
    expect(screen.getByText(/^Finished in/)).toHaveTextContent("Finished in 22 darts");
    expect(screen.getByText("90.9%")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Play Again" })).toBeEnabled());
    expect(api.roundTheBoardGames).toEqual([
      { gameId: expect.any(String), dartsPerDouble: [3, ...Array(19).fill(1)] },
    ]);

    await click("Done");
    expect(screen.getByRole("button", { name: /^Start Round The Board/ })).toBeInTheDocument();
    expect(router.history).toEqual(["/", "/practice"]);
  });

  it("opens its history under Stats from the result, in the game's place, and Back goes to Practice", async () => {
    await openRoundTheBoard();
    for (let double = 1; double <= 20; double++) await click("Hit");
    await waitFor(() => expect(screen.getByRole("button", { name: "Play Again" })).toBeEnabled());

    await click("View History");

    expect(router.location).toBe("/stats/round-the-board");
    expect(screen.getByRole("link", { name: "Stats" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByRole("button", { name: /personal best 20 darts/ })).toBeInTheDocument();
    await clickFirst("Back");
    expect(router.history).toEqual(["/", "/practice"]);
    expect(screen.getByRole("button", { name: /^Start Round The Board/ })).toBeInTheDocument();
  });

  it("can't miss a 100th time at a double: that dart has to be the hit", async () => {
    await openRoundTheBoard();

    for (let dart = 0; dart < 99; dart++) await click("Miss");

    expect(screen.getByRole("button", { name: "Miss" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("the next dart has to be the hit");
    await click("Hit");
    expect(target()).toBe("Double 2");
    expect(screen.getByRole("button", { name: "Miss" })).toBeEnabled();
  });

  it("keeps a game that couldn't be saved: Retry, or Done and resume it later", async () => {
    api.fail("POST", /roundTheBoard/, 500);
    await openRoundTheBoard();
    for (let double = 1; double <= 20; double++) await click("Hit");

    expect(await screen.findByText(/Couldn't save this game/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play Again" })).toBeDisabled();
    await click("Done");
    await click(/^Resume Round The Board/);

    await click("Retry");

    await waitFor(() => expect(screen.getByRole("button", { name: "Play Again" })).toBeEnabled());
    expect(api.roundTheBoardGames).toHaveLength(1);
    await click("Play Again");
    expect(target()).toBe("Double 1");
  });

  it("resumes a game in progress after leaving the app", async () => {
    await openRoundTheBoard();
    await click("Hit");
    await click("Miss");
    cleanup();

    await openRoundTheBoard(/^Resume Round The Board/);

    expect(target()).toBe("Double 2");
    expect(stat("At this double:")).toBe("1");
  });

  it("offers the game in progress on Play, to resume", async () => {
    await openRoundTheBoard();
    await click("Hit");
    act(() => router.back());
    await tab("Play");

    await click("Resume Round the Board Round the Board Throwing at double 2");

    expect(target()).toBe("Double 2");
    expect(router.history).toEqual(["/", "/practice", "/", "/practice/round-the-board"]);
  });

  it("offers a finished game that wasn't saved on Play, to save", async () => {
    api.fail("POST", /roundTheBoard/, 500);
    await openRoundTheBoard();
    for (let double = 1; double <= 20; double++) await click("Hit");
    await screen.findByText(/Couldn't save this game/);
    await click("Done");
    await tab("Play");

    await click("Resume Round the Board Round the Board Finished: not saved yet");

    expect(screen.getByText("Round complete!")).toBeInTheDocument();
  });

  it("shows the game on a refresh, and Practice when there's none", async () => {
    await openRoundTheBoard();
    await click("Hit");
    cleanup();

    openApp("/practice/round-the-board");
    await screen.findByRole("img", { name: /^Dartboard/ });
    expect(target()).toBe("Double 2");
    await click("Menu");
    await click("End Game");
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "End game" }));
    cleanup();

    openApp("/practice/round-the-board");

    expect(await screen.findByRole("button", { name: /^Start Round The Board/ })).toBeInTheDocument();
    expect(router.history).toEqual(["/practice"]);
  });

  it("ends the game from the menu, asking first, without saving it", async () => {
    await openRoundTheBoard();
    await click("Hit");

    await click("Menu");
    await click("End Game");
    const dialog = await screen.findByRole("alertdialog", { name: "End the game?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "End game" }));

    expect(screen.getByRole("button", { name: /^Start Round The Board/ })).toBeInTheDocument();
    expect(router.history).toEqual(["/", "/practice"]);
    expect(api.roundTheBoardGames).toEqual([]);
  });

  it("logs out from the menu, asking first", async () => {
    await openRoundTheBoard();

    await click("Menu");
    await click("Logout");
    const dialog = await screen.findByRole("alertdialog", { name: "Log out?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Log out" }));

    expect(await screen.findByText("Please log in to start playing.")).toBeInTheDocument();
  });
});

describe("Bob's 27", () => {
  async function openBobs27(name = /^Start Bob's 27/) {
    await signedInHome();
    await tab("Practice");
    await click(name);
    await screen.findByRole("img", { name: /^Dartboard/ });
    expect(router.location).toBe("/practice/bobs-27");
    expect(screen.queryByRole("navigation")).toBeNull();
  }

  const stat = (name: string) => screen.getByText(name).nextElementSibling?.textContent;
  const aimingAt = (target: string) =>
    expect(screen.getByRole("img", { name: `Dartboard: aiming at ${target}` })).toBeInTheDocument();
  /** Answers the question a round that ends the game asks. */
  const answer = async (name: string) =>
    userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name }));
  const saved = () => waitFor(() => expect(screen.getByRole("button", { name: "Play Again" })).toBeEnabled());

  it("plays from double 1 to the bullseye, a tap a round, with an undo, then shows the score and grade, saved", async () => {
    await openBobs27();
    aimingAt("double 1");
    expect(stat("Score:")).toBe("27");
    expect(stat("Round:")).toBe("1/21");
    expect(screen.getByText("+2 for each hit, −2 for none")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();

    await click("2 hits");
    aimingAt("double 2");
    expect(stat("Score:")).toBe("31");
    await click("0 hits");
    expect(stat("Score:")).toBe("27");
    await click("Undo");
    aimingAt("double 2");
    expect(stat("Score:")).toBe("31");

    for (let round = 2; round <= 20; round++) await click("1 hit");
    aimingAt("the bullseye");
    expect(screen.getByText("Bullseye")).toBeInTheDocument();
    expect(stat("Score:")).toBe("449");

    // The last round asks, as the game is then saved with no undo.
    await click("3 hits");
    expect(await screen.findByRole("alertdialog", { name: "Finish the game?" })).toHaveTextContent(
      "3 hits at the bullseye: you finish on 599.",
    );
    await answer("Go back");
    expect(stat("Score:")).toBe("449");
    await click("3 hits");
    await answer("Finish");

    expect(await screen.findByText("Game complete!")).toBeInTheDocument();
    expect(screen.getByText(/^You scored/)).toHaveTextContent("You scored 599");
    expect(screen.getByText("Strong")).toBeInTheDocument();
    expect(screen.getByText("24 of 63 darts hit")).toBeInTheDocument();
    await saved();
    expect(api.bobs27Games).toEqual([{ gameId: expect.any(String), hitsPerDouble: [2, ...Array(19).fill(1), 3] }]);

    await click("Done");
    expect(screen.getByRole("button", { name: /^Start Bob's 27/ })).toBeInTheDocument();
    expect(router.history).toEqual(["/", "/practice"]);
  });

  it("ends in a bust, asking first, and saves and grades it; its history is then under Stats", async () => {
    await openBobs27();
    for (let round = 1; round <= 4; round++) await click("0 hits");
    expect(stat("Score:")).toBe("7");

    await click("0 hits");
    expect(await screen.findByRole("alertdialog", { name: "Is that a bust?" })).toHaveTextContent(
      "0 hits at double 5: you finish on −3.",
    );
    await answer("Finish");

    expect(await screen.findByText("Bust!")).toBeInTheDocument();
    expect(screen.getByText("Off day")).toBeInTheDocument();
    expect(screen.getByText("0 of 15 darts hit, out at double 5")).toBeInTheDocument();
    await saved();
    expect(api.bobs27Games).toHaveLength(1);

    await click("View History");
    expect(router.location).toBe("/stats/bobs-27");
    expect(await screen.findByRole("button", { name: /−3 ?Off day/ })).toBeInTheDocument();
    await clickFirst("Back");
    expect(router.history).toEqual(["/", "/practice"]);
  });

  it("turns dark mode on and off from a practice game's menu", async () => {
    await openBobs27();
    await click("Menu");

    const dark = within(screen.getByRole("dialog", { name: "Bob's 27 menu" })).getByRole("switch", { name: "Dark mode" });
    await userEvent.click(dark);
    expect(document.documentElement).toHaveClass("dark");
    await userEvent.click(dark);
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("shows the game so far from the menu, and goes back to it", async () => {
    await openBobs27();
    await click("Menu");
    await click("Game History");
    expect(screen.getByText("No rounds yet. You start on 27.")).toBeInTheDocument();
    await click("Back to Game");
    await click("1 hit");
    await click("0 hits");

    await click("Menu");
    await click("Game History");

    const rows = within(screen.getByRole("table", { name: "Hits, points and score in each round" })).getAllByRole("row");
    expect(rows.slice(1).map((row) => row.textContent)).toEqual(["Double 11+229", "Double 20−425"]);
    await click("Back to Game");
    aimingAt("double 3");
  });

  it("keeps a game that couldn't be saved, and one of each practice game, to resume from Play", async () => {
    api.fail("POST", /bobs27/, 500);
    await openBobs27();
    for (let round = 1; round <= 5; round++) await click("0 hits");
    await answer("Finish");
    expect(await screen.findByText(/Couldn't save this game/)).toBeInTheDocument();
    await click("Done");
    await click(/^Start Round The Board/);
    act(() => router.back());
    await tab("Play");
    expect(screen.getByRole("button", { name: /^Resume Round the Board/ })).toBeInTheDocument();

    await click("Resume Bob's 27 Bob's 27 Finished: not saved yet");
    await click("Retry");
    await saved();
    expect(api.bobs27Games).toHaveLength(1);

    await click("Play Again");
    await click("1 hit");
    act(() => router.back());
    await click("Resume Bob's 27 Bob's 27 On 29, throwing at double 2");
    aimingAt("double 2");
  });

  it("shows the game on a refresh; ended from the menu it isn't saved, and its address is then Practice", async () => {
    await openBobs27();
    await click("3 hits");
    cleanup();

    openApp("/practice/bobs-27");
    await screen.findByRole("img", { name: "Dartboard: aiming at double 2" });
    await click("Menu");
    await click("End Game");
    await answer("End game");
    expect(api.bobs27Games).toEqual([]);
    cleanup();

    openApp("/practice/bobs-27");
    expect(await screen.findByRole("button", { name: /^Start Bob's 27/ })).toBeInTheDocument();
    expect(router.history).toEqual(["/practice"]);
  });
});

describe("121 Finish", () => {
  async function openFinish121() {
    await signedInHome();
    await tab("Practice");
    await click(/^Start 121 Finish/);
    await screen.findByRole("group", { name: "How your attempt at 121 went" });
    expect(router.location).toBe("/practice/121-finish");
    expect(screen.queryByRole("navigation")).toBeNull();
  }

  const stat = (name: string) => screen.getByText(name).nextElementSibling?.textContent;
  const aimingAt = (target: number) =>
    expect(screen.getByRole("group", { name: `How your attempt at ${target} went` })).toBeInTheDocument();
  /** Answers the question that finishing asks. */
  const answer = async (name: string) =>
    userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name }));
  const saved = () => waitFor(() => expect(screen.getByRole("button", { name: "Play Again" })).toBeEnabled());

  it("plays an attempt a tap, with an undo, until the player finishes, then shows the highest checkout, saved", async () => {
    await openFinish121();
    expect(stat("Base:")).toBe("121");
    expect(stat("Highest:")).toBe("–");
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Finish" })).toBeDisabled();

    await click("Missed");
    aimingAt(121);
    await click("Within 9");
    aimingAt(122);
    expect(stat("Base:")).toBe("121");
    await click("3 darts");
    aimingAt(123);
    expect(stat("Base:")).toBe("122");
    expect(stat("Attempts:")).toBe("3");
    expect(screen.getByText("Nine darts. Check it out for 124, miss for 122.")).toBeInTheDocument();
    await click("Within 6");
    aimingAt(124);
    await click("Undo");
    aimingAt(123);
    expect(stat("Highest:")).toBe("122");
    await click("Missed");

    await click("Finish");
    expect(await screen.findByRole("alertdialog", { name: "Finish the game?" })).toHaveTextContent(
      "Your highest checkout is 122, in 3 attempts.",
    );
    await answer("Go back");
    aimingAt(122);
    await click("Finish");
    await answer("Finish");

    expect(await screen.findByText("Game finished")).toBeInTheDocument();
    expect(screen.getByText(/^Highest checkout/)).toHaveTextContent("Highest checkout 122");
    expect(screen.getByText("in 3 attempts")).toBeInTheDocument();
    expect(screen.getByText("4 attempts in all")).toBeInTheDocument();
    await saved();
    expect(api.finish121Games).toEqual([{ gameId: expect.any(String), attempts: [0, 9, 3, 0] }]);

    await click("View History");
    expect(router.location).toBe("/stats/121-finish");
    expect(await screen.findByRole("button", { name: /personal best ?122 ?3 attempts/ })).toBeInTheDocument();
    await clickFirst("Back");
    expect(router.history).toEqual(["/", "/practice"]);

    await tab("Stats");
    await userEvent.click(screen.getByRole("button", { name: /^121 Finish History/ }));
    expect(router.location).toBe("/stats/121-finish");
    expect(await screen.findByRole("button", { name: /personal best/ })).toBeInTheDocument();
  });

  it("is completed by checking out 170, asking first; three darts isn't offered where it can't be done", async () => {
    await openFinish121();
    for (let target = 121; target < 159; target++) await click("Within 6");
    expect(screen.getByRole("button", { name: "3 darts" })).toBeDisabled();
    for (let target = 159; target < 170; target++) await click("Within 6");
    aimingAt(170);
    expect(screen.getByText("Nine darts. Check it out to complete the game, miss for 169.")).toBeInTheDocument();

    await click("3 darts");
    expect(await screen.findByRole("alertdialog", { name: "Checked out 170?" })).toHaveTextContent("That completes the game.");
    await answer("Go back");
    aimingAt(170);
    await click("3 darts");
    await answer("Finish");

    expect(await screen.findByText("Game complete!")).toBeInTheDocument();
    expect(screen.getByText("in 50 attempts")).toBeInTheDocument();
    await saved();
    expect(api.finish121Games).toEqual([{ gameId: expect.any(String), attempts: [...Array(49).fill(6), 3] }]);
  });

  it("shows the game so far from the menu, and goes back to it", async () => {
    await openFinish121();
    await click("Menu");
    await click("Game History");
    expect(screen.getByText("No attempts yet. You start on 121.")).toBeInTheDocument();
    await click("Back to Game");
    await click("Within 6");
    await click("Menu");
    await click("Game History");
    expect(screen.getByRole("table", { name: "Target and result of each attempt" })).toHaveTextContent("1121Within 6");
    await click("Back to Game");
    aimingAt(122);
  });

  it("keeps a game that couldn't be saved, even with no checkout, to resume from Play", async () => {
    api.fail("POST", /finish121/, 500);
    await openFinish121();
    await click("Missed");
    await click("Finish");
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("You haven't checked out yet.");
    await answer("Finish");
    expect(await screen.findByText("No checkouts this time")).toBeInTheDocument();
    expect(await screen.findByText(/Couldn't save this game/)).toBeInTheDocument();
    await click("Done");
    await tab("Play");

    await click("Resume 121 Finish 121 Finish Finished: not saved yet");
    await click("Retry");
    await saved();
    expect(api.finish121Games).toHaveLength(1);

    await click("Play Again");
    await click("3 darts");
    act(() => router.back());
    await click("Resume 121 Finish 121 Finish On 122, base 121");
    aimingAt(122);
  });

  it("shows the game on a refresh, full at 500 attempts; ended from the menu, it isn't saved", async () => {
    await openFinish121();
    await click("Missed");
    cleanup();
    const stored = JSON.parse(localStorage.getItem("dartsy.finish121")!);
    stored.game.attempts = Array(500).fill(0);
    localStorage.setItem("dartsy.finish121", JSON.stringify(stored));

    openApp("/practice/121-finish");
    expect(await screen.findByText("That's 500 attempts, the most a game can have.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Missed" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Finish" })).toBeEnabled();
    await click("Menu");
    await click("End Game");
    await answer("End game");
    expect(api.finish121Games).toEqual([]);
    cleanup();

    openApp("/practice/121-finish");
    expect(await screen.findByRole("button", { name: /^Start 121 Finish/ })).toBeInTheDocument();
  });
});

describe("Tournaments", () => {
  const ID = "00000000-0000-4000-8000-000000000001";

  beforeEach(() => {
    sessionStorage.clear();
  });

  it("lists the tournaments, opens one, and goes back to the list", async () => {
    api.tournaments = [fakeTournament()];
    await signedInHome();

    await tab("Tournaments");
    await click(/^Friday Knockout/);

    expect(router.location).toBe(`/tournament?id=${ID}`);
    expect(await screen.findByRole("heading", { name: "Friday Knockout" })).toBeInTheDocument();
    expect(currentTab()).toBe("Tournaments");
    await clickFirst("Back to Tournaments");
    expect(router.history).toEqual(["/", "/tournaments"]);
  });

  it("shows a venue's tournaments, and goes back to the list", async () => {
    api.tournaments = [fakeTournament()];
    await signedInHome();
    await tab("Tournaments");

    await click(/^The Crown/);
    expect(await screen.findByRole("heading", { name: "The Crown" })).toBeInTheDocument();
    await click(/^Friday Knockout/);
    expect(router.location).toBe(`/tournament?id=${ID}`);
    act(() => router.back());
    await clickFirst("Back to Tournaments");

    expect(screen.getByRole("heading", { name: "Tournaments" })).toBeInTheDocument();
    expect(router.history).toEqual(["/", "/tournaments"]);
  });

  it("comes back from a tournament to the list's tab it was opened from", async () => {
    api.tournaments = [fakeTournament({ results: [{ top: 2, bottom: 0 }, { top: 2, bottom: 0 }, { top: 0, bottom: 2 }] })];
    await signedInHome();
    await tab("Tournaments");

    await userEvent.click(screen.getByRole("tab", { name: "Results" }));
    expect(router.history).toEqual(["/", "/tournaments?tab=results"]);
    await click(/^Friday Knockout/);
    await clickFirst("Back to Tournaments");

    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent("Results");
    expect(await screen.findByRole("button", { name: /^Friday Knockout/ })).toBeInTheDocument();
  });

  it.each([0, 1])("goes back to the list from a tournament the tab returned to (Back button %i)", async (button) => {
    api.tournaments = [fakeTournament({ results: [{ top: 2, bottom: 0 }, { top: 2, bottom: 0 }, { top: 0, bottom: 2 }] })];
    await signedInHome();
    await tab("Tournaments");
    await userEvent.click(screen.getByRole("tab", { name: "Results" }));
    await click(/^Friday Knockout/);
    await tab("Practice");
    await tab("Tournaments");
    await screen.findByRole("heading", { name: "Friday Knockout" });

    await userEvent.click(screen.getAllByRole("button", { name: "Back to Tournaments" })[button]!);

    expect(router.location).toBe("/tournaments?tab=results");
  });

  it("goes back through a venue to the list after the tab returned to the venue", async () => {
    api.tournaments = [fakeTournament()];
    await signedInHome();
    await tab("Tournaments");
    await click(/^The Crown/);
    const venue = router.location;
    await tab("Practice");
    await tab("Tournaments");
    await click(/^Friday Knockout/);

    await clickFirst("Back to Tournaments");
    expect(router.location).toBe(venue);
    await clickFirst("Back to Tournaments");
    expect(router.location).toBe("/tournaments");
  });

  it("goes back to the list from a tournament reached by the browser's Back from another tab", async () => {
    api.tournaments = [fakeTournament()];
    await signedInHome();
    await tab("Tournaments");
    await click(/^Friday Knockout/);
    await tab("Practice");
    act(() => router.back());
    await screen.findByRole("heading", { name: "Friday Knockout" });

    await clickFirst("Back to Tournaments");

    expect(router.location).toBe("/tournaments");
  });

  it("creates a tournament and opens its page in the wizard's place", async () => {
    await signedInHome();
    await tab("Tournaments");
    await click("Create");
    await click("Cancel");
    expect(router.history).toEqual(["/", "/tournaments"]);
    await click("Create");
    await userEvent.type(screen.getByRole("textbox", { name: "Code" }), `${TOURNAMENT_CODE}{Enter}`);

    await userEvent.type(await screen.findByRole("combobox", { name: "Venue" }), "The Bell");
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: dateLimits(new Date()).max } });
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "19:30" } });
    await click("Next");
    for (const name of ["Ann", "Bob", "Cat", "Dan"]) {
      await userEvent.type(screen.getByRole("textbox", { name: "Player name" }), `${name}{Enter}`);
    }
    await click("Create Tournament");

    await waitFor(() =>
      expect(router.history).toEqual(["/", "/tournaments", `/tournament?id=${api.tournaments[0]!.tournamentId}`]),
    );
  });

  it("goes back to a shared tournament after signing in from it", async () => {
    sessionStorage.setItem(RETURN_TO_KEY, `/tournament?id=${ID}`);

    openApp();

    // The page itself: the router's address changes a moment before it's drawn.
    await screen.findAllByRole("button", { name: "Back to Tournaments" });
    expect(router.history).toEqual([`/tournament?id=${ID}`]);
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBeNull();
    // The list, not out of the app to the sign-in page.
    await clickFirst("Back to Tournaments");
    expect(router.history).toEqual(["/tournaments"]);
  });

  it("asks someone signed out to log in at the profile, which every email links to, and comes back to it", async () => {
    session.token = undefined;
    router.reset("/profile");
    render(<App />);
    await clickFirst("Login");
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBe("/profile");
  });

  it("stays on Play after an ordinary sign-in", async () => {
    await signedInHome();

    expect(router.history).toEqual(["/"]);
  });
});
