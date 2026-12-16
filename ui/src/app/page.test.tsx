import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Home from "@/app/page";
import { navigate } from "@/lib/navigate";
import { RETURN_TO_KEY } from "@/lib/return-to";
import {
  amplifyAuthModule,
  api,
  fakeTournament,
  historyMatch,
  resetFakes,
  roundTheBoardHistoryGame,
  session,
} from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
// Going to a tournament's page is a full page load, which happy-dom can't do: tests see where it would go.
vi.mock("@/lib/navigate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/navigate")>()),
  navigate: vi.fn(),
}));

/*
 * The app as a user sees it: the page with its real hooks and components, against the fake match-engine. The hooks'
 * own tests cover the rules and failure cases; these check that the screens are wired to them.
 */

beforeEach(() => {
  resetFakes();
});

const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
/** The first of the buttons with this name: a history screen has a Back at the top and another at the bottom. */
const clickFirst = (name: string) => userEvent.click(screen.getAllByRole("button", { name })[0]!);

async function signedInHome() {
  render(<Home />);
  await screen.findByText("Play N01");
}

/** Sets up a best-of-1 match from the home screen. */
async function startMatch(opponent: "Play Against Bot" | "Local 2 Player Game", startingScore = "301") {
  await click("Play N01");
  await click(opponent);
  await click("Next");
  await userEvent.click(screen.getByRole("tab", { name: startingScore }));
  await click("Next");
  act(() => screen.getByRole("slider").focus());
  await userEvent.keyboard("{Home}");
  await click("Start Game");
  await screen.findByRole("button", { name: "Enter score" });
}

/** Types a score on the keypad and enters it. */
async function enter(score: number) {
  for (const digit of String(score)) await click(digit);
  await click("Enter score");
}

const legsWon = (name: string) => screen.getByLabelText(new RegExp(`^${name} legs won:`)).textContent;

describe("the app", () => {
  it("asks a signed-out user to log in, and starts sign-in", async () => {
    session.token = undefined;
    render(<Home />);

    expect(await screen.findByText("Please log in to start playing.")).toBeInTheDocument();
    const [headerLogin, mainLogin] = screen.getAllByRole("button", { name: "Login" });
    await userEvent.click(mainLogin);
    await userEvent.click(headerLogin);

    expect(amplifyAuthModule.signInWithRedirect).toHaveBeenCalledTimes(2);
  });

  it("plays a local match to the end: scores, a bust, the checkout, the winner, the stats, then home", async () => {
    await signedInHome();
    await startMatch("Local 2 Player Game");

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
    expect(screen.getByText("Best Leg (Darts)").parentElement).toHaveTextContent("9");
    // The bull missed, then the 121 checkout's one dart at a double; Bob had none.
    expect(screen.getByText("Checkout %").parentElement).toHaveTextContent("50.0% (1/2)-");
    await click("Back to Home");
    expect(screen.getByRole("button", { name: "Play N01" })).toBeInTheDocument();
  });

  it("goes back home when setting up a match is cancelled", async () => {
    await signedInHome();
    await click("Play N01");

    await click("Cancel");

    expect(screen.getByRole("button", { name: "Play N01" })).toBeInTheDocument();
    expect(api.requests.some((r) => r.path.endsWith("configure"))).toBe(false);
  });

  it("corrects a visit by selecting it in the history", async () => {
    await signedInHome();
    await startMatch("Local 2 Player Game");
    await enter(100);

    await click("Correct Player 1's score of 100 at 3 darts");
    await enter(140);

    expect(screen.getByText("161")).toBeInTheDocument();
  });

  it("chooses who throws first before the first visit, asking first", async () => {
    await signedInHome();
    await startMatch("Local 2 Player Game");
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
    await startMatch("Play Against Bot", "501");

    await click(/^Make Bot .* throw first$/);
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirm" }));

    expect(screen.getByText("Throwing…")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Throwing…")).toBeNull(), { timeout: 4000 });
    expect(screen.queryByRole("button", { name: /throw first$/ })).toBeNull();
  });

  it("plays against a bot, which throws its own visits", { timeout: 10_000 }, async () => {
    await signedInHome();
    await startMatch("Play Against Bot", "501");
    expect(screen.getByLabelText("Bot")).toBeInTheDocument();

    await enter(60);

    expect(screen.getByText("Throwing…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1" })).toBeDisabled();
    // The bot's turn takes a second; allow for a slow CI runner.
    await waitFor(() => expect(screen.queryByText("Throwing…")).toBeNull(), { timeout: 4000 });
    expect(screen.getByRole("button", { name: "1" })).toBeEnabled();

    // The match stats show the bot as one, and the player's flag, as the scoreboard does.
    await click("Menu");
    await click("Match Stats");
    expect(screen.getByText("Match Statistics")).toBeInTheDocument();
    expect(screen.getByLabelText("Bot")).toBeInTheDocument();
    expect(screen.getByText("🇬🇧")).toBeInTheDocument();
  });

  it("opens the match stats and averages from the match menu, and ends the match", async () => {
    await signedInHome();
    await startMatch("Local 2 Player Game");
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
    expect(screen.getByRole("button", { name: "Play N01" })).toBeInTheDocument();
  });

  it("edits the profile with the device's keyboard and the country list, and saves it trimmed", async () => {
    await signedInHome();

    await click(/Edit profile$/);
    const name = screen.getByLabelText("Player Name");
    expect(name).not.toHaveAttribute("inputmode");
    await userEvent.type(name, "{Backspace}{Backspace}x ");
    expect(name).toHaveValue("Alix ");
    await userEvent.click(screen.getByRole("combobox", { name: "Location" }));
    await userEvent.click(await screen.findByRole("option", { name: "🇮🇪 Ireland" }));
    await click("Save Profile");

    await waitFor(() => expect(api.user).toMatchObject({ name: "Alix", location: "IE" }));
    expect(screen.getByRole("button", { name: "Alix, Edit profile" })).toBeInTheDocument();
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
  });

  it("shows the lifetime stats", async () => {
    Object.assign(api.lifetimeStats, { gamesPlayed: 3, gamesWon: 1, highestCheckout: 121, bestLeg: 15, numberOfDartsThrown: 90, totalScore: 1500 });
    await signedInHome();

    await click("Lifetime Stats");

    const row = (label: string) => screen.getByText(label).parentElement;
    expect(await screen.findByText("Your all-time performance overview.")).toBeInTheDocument();
    expect(row("Games Won")).toHaveTextContent("1 (33.3%)");
    expect(row("Highest Checkout")).toHaveTextContent("121");
    expect(row("Lifetime Average")).toHaveTextContent("50.00");
    await click("Back");
    expect(screen.getByRole("button", { name: "Play N01" })).toBeInTheDocument();
  });

  it("shows the game history from the header's History, and opens a match", async () => {
    api.history = [historyMatch("m1", "2026-12-10T18:30:00.000Z")];
    await signedInHome();

    await click("History");
    await click("Game History");

    expect(await screen.findByRole("list", { name: "Completed matches" })).toBeInTheDocument();
    await click(/vs Bob/);
    expect(await screen.findByRole("heading", { name: "Leg 3" })).toBeInTheDocument();
    await clickFirst("Back to History");
    await clickFirst("Back");
    expect(screen.getByRole("heading", { name: "History" })).toBeInTheDocument();
    await click("Back");
    expect(screen.getByRole("button", { name: "Play N01" })).toBeInTheDocument();
  });

  it("shows the Round the Board history from the header's History, and opens a game", async () => {
    api.roundTheBoardHistory = [roundTheBoardHistoryGame("g1", "2026-12-10T18:30:00.000Z")];
    await signedInHome();

    await click("History");
    await click("Round The Board History");

    await userEvent.click(await screen.findByRole("button", { name: /81 darts/ }));
    expect(await screen.findByRole("table", { name: "Darts and success rate at each double" })).toBeInTheDocument();
    await clickFirst("Back to History");
    await clickFirst("Back");
    await click("Back");
    expect(screen.getByRole("button", { name: "Play N01" })).toBeInTheDocument();
  });

  it("logs out", async () => {
    await signedInHome();

    await click("Logout");

    expect(await screen.findByText("Please log in to start playing.")).toBeInTheDocument();
    expect(amplifyAuthModule.signOut).toHaveBeenCalled();
  });
});

describe("Round the Board", () => {
  /** Opens Round the Board from the home screen. */
  async function openRoundTheBoard(name = "Round The Board") {
    await signedInHome();
    await click(name);
    await screen.findByRole("img", { name: /^Dartboard/ });
  }

  const target = () => screen.getByText(/^Double \d+$/).textContent;
  const stat = (name: string) => screen.getByText(name).nextElementSibling?.textContent;

  it("offers Play N01 and Round The Board on the home screen", async () => {
    await signedInHome();

    expect(screen.getByRole("button", { name: "Play N01" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Round The Board" })).toBeInTheDocument();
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

    await click("Home");
    expect(screen.getByRole("button", { name: "Round The Board" })).toBeInTheDocument();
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

  it("keeps a game that couldn't be saved: Retry, or Home and resume it later", async () => {
    api.fail("POST", /roundTheBoard/, 500);
    await openRoundTheBoard();
    for (let double = 1; double <= 20; double++) await click("Hit");

    expect(await screen.findByText(/Couldn't save this game/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play Again" })).toBeDisabled();
    await click("Home");
    await click("Resume Round The Board");

    await click("Retry");

    await waitFor(() => expect(screen.getByRole("button", { name: "Play Again" })).toBeEnabled());
    expect(api.roundTheBoardGames).toHaveLength(1);
    await click("Play Again");
    expect(target()).toBe("Double 1");
  });

  it("resumes a game in progress after leaving the page", async () => {
    await openRoundTheBoard();
    await click("Hit");
    await click("Miss");
    cleanup();

    await openRoundTheBoard("Resume Round The Board");

    expect(target()).toBe("Double 2");
    expect(stat("At this double:")).toBe("1");
  });

  it("ends the game from the menu, asking first, without saving it", async () => {
    await openRoundTheBoard();
    await click("Hit");

    await click("Menu");
    await click("End Game");
    const dialog = await screen.findByRole("alertdialog", { name: "End the game?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "End game" }));

    expect(screen.getByRole("button", { name: "Round The Board" })).toBeInTheDocument();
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

describe("Tournament Play", () => {
  const ID = "00000000-0000-4000-8000-000000000001";

  beforeEach(() => {
    vi.mocked(navigate).mockReset();
    sessionStorage.clear();
    window.history.replaceState(null, "", "/");
  });

  it("is on the home screen, signed in only", async () => {
    session.token = undefined;
    render(<Home />);
    await screen.findByText("Please log in to start playing.");
    expect(screen.queryByRole("button", { name: "Tournament Play" })).toBeNull();
    cleanup();
    session.token = "token";

    await signedInHome();

    expect(screen.getByRole("button", { name: "Tournament Play" })).toBeEnabled();
  });

  it("lists the tournaments, opens one on its own page, and goes back home", async () => {
    api.tournaments = [fakeTournament()];
    await signedInHome();

    await click("Tournament Play");
    await click("View Tournaments");
    await click(/^Friday Knockout/);

    expect(navigate).toHaveBeenCalledWith(`/tournament?id=${ID}`);
    await clickFirst("Back");
    await click("Back");
    expect(screen.getByText("Play N01")).toBeInTheDocument();
  });

  it("shows a venue's tournaments, and goes back to the list", async () => {
    api.tournaments = [fakeTournament()];
    await signedInHome();
    await click("Tournament Play");
    await click("View Tournaments");

    await click(/^The Crown/);
    expect(await screen.findByRole("heading", { name: "The Crown" })).toBeInTheDocument();
    await click(/^Friday Knockout/);
    expect(navigate).toHaveBeenCalledWith(`/tournament?id=${ID}`);
    await clickFirst("Back to Tournaments");

    expect(screen.getByRole("heading", { name: "Tournaments" })).toBeInTheDocument();
  });

  it("creates a tournament and opens its draw", async () => {
    await signedInHome();
    await click("Tournament Play");
    await click("Create Tournament");
    await click("Cancel");
    await click("Create Tournament");

    await userEvent.type(screen.getByRole("combobox", { name: "Venue" }), "The Bell");
    await click("Next");
    for (const name of ["Ann", "Bob", "Cat", "Dan"]) {
      await userEvent.type(screen.getByRole("textbox", { name: "Player name" }), `${name}{Enter}`);
    }
    await click("Make Draw");

    await waitFor(() => expect(navigate).toHaveBeenCalledWith(`/tournament?id=${api.tournaments[0]!.tournamentId}`));
  });

  it("opens the list when back from a tournament's page", async () => {
    window.history.replaceState(null, "", "/?view=tournaments");

    render(<Home />);

    expect(await screen.findByRole("heading", { name: "Tournaments" })).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("goes back to a shared tournament after signing in from it", async () => {
    sessionStorage.setItem(RETURN_TO_KEY, `/tournament?id=${ID}`);

    await signedInHome();

    expect(navigate).toHaveBeenCalledWith(`/tournament?id=${ID}`);
    expect(sessionStorage.getItem(RETURN_TO_KEY)).toBeNull();
  });

  it("stays home after an ordinary sign-in", async () => {
    await signedInHome();

    expect(navigate).not.toHaveBeenCalled();
  });
});
