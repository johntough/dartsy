import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/test/app";
import { api, cricketHistoryGame, resetFakes, router } from "@/test/fakes";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
vi.mock("aws-amplify/auth", async () => (await import("@/test/fakes")).amplifyAuthModule);
vi.mock("aws-amplify/utils", async () => (await import("@/test/fakes")).utilsModule);
vi.mock("@/hooks/use-toast", async () => (await import("@/test/fakes")).toastModule);
vi.mock("next/navigation", async () => (await import("@/test/fakes")).navigationModule);

/**
 * The bot's visits, by number: its first, second and so on, and three misses after these. Like the real ones (tested in
 * lib/bot), the same visit every time at the same point of a game.
 */
const botVisits: string[][] = [];
vi.mock("@/lib/bot/bot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/bot/bot")>()),
  botVisitFor: (game: { visits: unknown[] }) => botVisits[Math.floor(game.visits.length / 2)] ?? ["M", "M", "M"],
}));

/*
 * Cricket as a player sees it (spec: cricket): the set-up, the board and its choice, the bot's turns, the result and
 * the history, with the real hook and components against the fake match-engine. The rules, the bot and storage have
 * their own tests. The clock is faked, so a bot's turn takes no time.
 */

beforeEach(() => {
  resetFakes();
  botVisits.length = 0;
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
});

const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const bar = () => screen.getByRole("navigation", { name: "Sections" });
const tab = (name: string) => userEvent.click(within(bar()).getByRole("link", { name }));

function openApp(path = "/") {
  router.reset(path);
  render(<App />);
}

async function openCricket() {
  openApp();
  await screen.findByRole("button", { name: "New Match" });
  await tab("Practice");
  await click(/^Start Cricket/);
  expect(router.location).toBe("/practice/cricket");
  expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
}

/** Lets the bot take its turn: its wait, its darts, and the pause after a winning visit. */
const botThrows = () => act(async () => void vi.advanceTimersByTime(5000));

/** Taps a target on the board, then the bed that was hit: "Treble", "Bullseye" and so on. */
async function hit(target: string, bed: string) {
  await userEvent.click(screen.getByRole("button", { name: new RegExp(`^${target}, `) }));
  const choice = await screen.findByRole("dialog");
  await userEvent.click(within(choice).getByRole("button", { name: new RegExp(`^${bed}`) }));
}

const row = (name: string) => screen.getByRole("rowheader", { name: new RegExp(`^${name}`) });
const slots = () => within(screen.getByRole("region", { name: /visit/ })).getAllByText(/./).map((slot) => slot.textContent);
const saved = () => waitFor(() => expect(screen.getByRole("button", { name: "Play Again" })).toBeEnabled());

describe("Cricket", () => {
  it("sets up at level 3 with the player first, and plays a game won on the bull, asking first, to its result and history", async () => {
    await openCricket();
    expect(screen.getByRole("button", { name: /Club player/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "You" })).toHaveAttribute("aria-pressed", "true");
    await click("Start");
    expect(screen.getByText("Against Club player bot · level 3")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^(20|19|18|17|16|15|Bull), / })).toHaveLength(7);
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();

    await hit("20", "Treble");
    expect(slots()).toEqual(["Your visit", "T20", "Dart 2", "Dart 3"]);
    expect(screen.getByRole("button", { name: "20, closed" })).toBeInTheDocument();
    await hit("19", "Treble");
    await hit("18", "Treble");
    // The bot's turn: the board can't be tapped.
    expect(screen.queryByRole("button", { name: /^17, / })).toBeNull();
    expect(screen.getByRole("button", { name: "Miss" })).toBeDisabled();
    await botThrows();
    expect(row("Bot")).toHaveTextContent("0");

    await hit("17", "Treble");
    await hit("16", "Treble");
    await hit("15", "Treble");
    await botThrows();
    await hit("Bull", "Bullseye");
    await hit("Bull", "Outer bull");
    const question = await screen.findByRole("alertdialog", { name: "Outer bull?" });
    expect(question).toHaveTextContent("That closes Bull and wins the game.");
    await userEvent.click(within(question).getByRole("button", { name: "Go back" }));
    expect(screen.getByRole("button", { name: "Bull, 2 of 3 marks" })).toBeInTheDocument();
    await hit("Bull", "Outer bull");
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Win the game" }));

    expect(await screen.findByText("You won")).toBeInTheDocument();
    expect(screen.getByText("Cricket · closed out")).toBeInTheDocument();
    expect(screen.getByText("In 8 darts, against Club player bot (level 3)")).toBeInTheDocument();
    expect(screen.getByText("Marks per round").nextElementSibling).toHaveTextContent("7.88");
    expect(within(screen.getByRole("list")).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "20dart 1",
      "19dart 2",
      "18dart 3",
      "17dart 4",
      "16dart 5",
      "15dart 6",
      "Bulldart 8",
    ]);
    await saved();
    expect(api.cricketGames).toEqual([
      {
        gameId: expect.any(String),
        botLevel: 3,
        firstThrower: "player",
        visits: [["T20", "T19", "T18"], ["M", "M", "M"], ["T17", "T16", "T15"], ["M", "M", "M"], ["D25", "S25"]],
      },
    ]);

    await click("View History");
    expect(router.location).toBe("/stats/cricket");
    const best = await screen.findByRole("button", { name: /personal best/ });
    expect(best).toHaveTextContent("Won0–0 · L37.88");
    await userEvent.click(best);
    expect(screen.getByText(/Closed 20 \(dart 1\), 19 \(dart 2\)/)).toBeInTheDocument();
  });

  it("asks which bed with the keyboard too, and closes the choice with Escape or Cancel", async () => {
    await openCricket();
    await click("Start");
    screen.getByRole("button", { name: "20, 0 of 3 marks" }).focus();
    await userEvent.keyboard("{Enter}");
    const choice = await screen.findByRole("dialog", { name: "20: single, double or treble?" });
    expect(within(choice).getByRole("button", { name: /^Single/ })).toHaveFocus();
    expect(within(choice).getByRole("button", { name: /^Treble/ })).toHaveTextContent("Closes 20");
    expect(within(choice).getByRole("button", { name: /^Double/ })).toHaveTextContent("2 of 3 marks");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await userEvent.click(screen.getByRole("button", { name: /^Bull, / }));
    expect(await screen.findByRole("dialog", { name: "Bull: outer or bullseye?" })).toBeInTheDocument();
    await click("Cancel");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.cricketGames).toEqual([]);
    expect(slots()).toEqual(["Your visit", "Dart 1", "Dart 2", "Dart 3"]);
  });

  it("takes back a dart before the bot throws, and the bot's visit with it after", async () => {
    botVisits.push(["S20", "T17", "M"]);
    await openCricket();
    await click("Start");
    await click("Miss");
    await click("Miss");
    await hit("19", "Single");
    // Undo in the bot's wait: it doesn't throw.
    await click("Undo");
    await botThrows();
    expect(slots()).toEqual(["Your visit", "Miss", "Miss", "Dart 3"]);
    expect(document.querySelectorAll('[data-dot="bot"]')).toHaveLength(0);

    await hit("19", "Single");
    await botThrows();
    expect(row("Bot")).toHaveTextContent("Bot · L3");
    expect(screen.getAllByRole("row")[2]).toHaveTextContent(/1 mark.*closed/);
    // Its darts stay on the board until the player's first dart: the two that hit, as a miss isn't on the board.
    expect(document.querySelectorAll('[data-dot="bot"]')).toHaveLength(2);

    await click("Undo");
    expect(slots()).toEqual(["Your visit", "Miss", "Miss", "Dart 3"]);
    expect(screen.getAllByRole("row")[2]).not.toHaveTextContent(/closed/);
  });

  it("plays the bot first at the level chosen, and shows the bot's win", async () => {
    botVisits.push(["T20", "T19", "T18"], ["T17", "T16", "T15"], ["D25", "S25"]);
    await openCricket();
    await click(/Tour card/);
    await click("The bot");
    await click("Start");
    expect(screen.getByText("Against Tour card bot · level 6")).toBeInTheDocument();
    await botThrows();
    for (let visit = 0; visit < 2; visit++) {
      await click("Miss");
      await click("Miss");
      await click("Miss");
      await botThrows();
    }

    expect(await screen.findByText("The bot won")).toBeInTheDocument();
    expect(screen.getByText("Cricket")).toBeInTheDocument();
    expect(screen.getByText("In 6 darts, against Tour card bot (level 6)")).toBeInTheDocument();
    await saved();
    expect(api.cricketGames).toEqual([expect.objectContaining({ botLevel: 6, firstThrower: "bot" })]);

    // Play Again keeps the choices.
    await click("Play Again");
    expect(screen.getByText("Against Tour card bot · level 6")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Miss" })).toBeDisabled();
  });

  it("resumes from Play after a refresh, mid-way through the bot's turn; ended from the menu, it isn't saved", async () => {
    await openCricket();
    await click("Start");
    await hit("20", "Double");
    await click("Miss");
    await click("Miss");
    cleanup();

    openApp("/");
    await screen.findByRole("button", { name: "New Match" });
    await click(/^Resume Cricket Cricket Against Club player bot: you 0, bot 0/);
    expect(router.location).toBe("/practice/cricket");
    await botThrows();
    expect(slots()).toEqual(["Your visit", "Dart 1", "Dart 2", "Dart 3"]);
    expect(screen.getByRole("button", { name: "20, 2 of 3 marks" })).toBeInTheDocument();

    await click("Menu");
    await click("Game History");
    expect(screen.getByRole("table")).toHaveTextContent("RoundYouBot1D20 Miss MissMiss Miss Miss");
    await click("Back to Game");
    await click("Menu");
    await click("End Game");
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "End game" }));
    // Back to Play, where it was opened from, with nothing to resume.
    expect(router.location).toBe("/");
    expect(api.cricketGames).toEqual([]);
    expect(screen.queryByRole("button", { name: /^Resume Cricket/ })).toBeNull();
  });

  it("keeps a game that couldn't be saved, to resume from Play and save", async () => {
    api.fail("POST", /cricket/, 500);
    botVisits.push(["T20", "T19", "T18"], ["T17", "T16", "T15"], ["D25", "S25"]);
    await openCricket();
    await click("The bot");
    await click("Start");
    for (let visit = 0; visit < 2; visit++) {
      await botThrows();
      for (let dart = 0; dart < 3; dart++) await click("Miss");
    }
    await botThrows();
    expect(await screen.findByText(/Couldn't save this game/)).toBeInTheDocument();
    await click("Done");
    await tab("Play");

    await click("Resume Cricket Cricket Finished: not saved yet");
    expect(screen.getByText("The bot won")).toBeInTheDocument();
    await click("Retry");
    await saved();
    expect(api.cricketGames).toHaveLength(1);
  });

  it("lists the history under Stats, a loss among them, with the best MPR", async () => {
    api.cricketHistory = [
      cricketHistoryGame("g2", "2026-12-21T10:00:00.000Z", {
        botLevel: 5,
        firstThrower: "bot",
        visits: [["T20", "T19", "T18"], ["M", "M", "M"], ["T17", "T16", "T15"], ["S20", "M", "M"], ["D25", "S25"]],
      }),
      cricketHistoryGame("g1", "2026-12-20T10:00:00.000Z"),
    ];
    openApp("/");
    await screen.findByRole("button", { name: "New Match" });
    await tab("Stats");
    await click(/^Cricket History/);
    expect(router.location).toBe("/stats/cricket");
    expect(await screen.findByRole("button", { name: /personal best/ })).toHaveTextContent("Won0–0 · L37.88");
    expect(screen.getByRole("button", { name: /Lost/ })).toHaveTextContent("Lost0–0 · L50.50");
    await userEvent.click(screen.getAllByRole("button", { name: "Back" })[0]!);
    expect(router.location).toBe("/stats");
  });
});
