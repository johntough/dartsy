import type { Page } from "@playwright/test";
import sharp from "sharp";
import { historyMatch, LEAGUE_CODE, TOURNAMENT_CODE } from "../src/test/fake-match-engine";
import { fakeLeague, fakeResult, type FakeSeason, SEASON_ID } from "../src/test/fake-leagues";
import { groupsTournament } from "../src/test/fake-groups";
import { fakeTournament } from "../src/test/fake-tournaments";
import { fixturesPath } from "../src/lib/league";
import { dateLimits } from "../src/lib/tournament-time";
import { PICTURE_WIDTH } from "../src/lib/pictures";
import { enter, enterCode, expect, openHome, openTab, startMatch, test, winLegAsPlayer1 } from "./fixtures";

/*
 * Takes the pictures of the app on the welcome page and in the guides, in each theme: npm run pictures. Not a test, so
 * the browser tests leave it out (playwright.config.ts). Run it when those screens change, and look at what changed.
 */

const PLAYERS = ["Priya S", "Tom B", "Jo M", "Mike R", "Ellie W", "Sam K", "Dev P", "Chris L"];
const TEAMS = ["The Anchor", "The Bell", "The Crown", "The Dolphin"];
const ID = "00000000-0000-4000-8000-000000000001";

const cup = (change: Parameters<typeof fakeTournament>[0] = {}) => {
  const now = new Date().toISOString();
  return fakeTournament({
    tournamentId: ID,
    name: "Friday Knockout",
    creatorSubject: "sub-bob",
    scoring: { startingScore: 501, boardCount: 2 },
    players: PLAYERS,
    stats: { 0: historyMatch("m", now) },
    results: [{ top: 3, bottom: 1 }, { top: 1, bottom: 3 }, ...Array(5).fill(null)],
    schedule: { 2: { state: "live", board: 1, legs: { top: 1, bottom: 0 } }, 3: { state: "waiting", board: 2 } },
    paired: { 1: { pairedAt: now, lastSeenAt: now } },
    ...change,
  });
};

const FIXTURES = [
  ["2026-10-05", "t1", "t2"],
  ["2026-10-05", "t3", "t4"],
  ["2026-10-12", "t1", "t3"],
  ["2026-10-12", "t2", "t4"],
  ["2026-10-19", "t4", "t1"],
  ["2026-10-19", "t3", "t2"],
].map(([date, homeId, awayId], index) => ({ fixtureId: `fixture${index + 1}`, date: date!, homeId: homeId!, awayId: awayId! }));

const season = (status: FakeSeason["status"]): FakeSeason => ({
  seasonId: SEASON_ID,
  name: "Winter",
  startDate: "2026-10-05",
  status,
  divisions: [
    {
      teams: TEAMS,
      fixtures: FIXTURES,
      version: 1,
      ...(status === "live" && {
        results: { fixture1: fakeResult(8, 4), fixture2: fakeResult(6, 6), fixture3: fakeResult(7, 5), fixture4: fakeResult(9, 3), fixture5: fakeResult(5, 7) },
      }),
    },
  ],
});

for (const dark of [false, true]) {
  const theme = dark ? "dark" : "light";
  test.describe(theme, () => {
    test.use({ dark, locale: "en-GB", viewport: { width: PICTURE_WIDTH / 2, height: 780 }, deviceScaleFactor: 2 });

    /** The screen's top `height` pixels, once anything moving has settled. */
    const take = async (page: Page, name: string, height = 616) => {
      await page.waitForTimeout(700);
      const image = await page.screenshot({ clip: { x: 0, y: 0, width: PICTURE_WIDTH / 2, height } });
      await sharp(image).webp({ quality: 82 }).toFile(`public/images/app/${name}-${theme}.webp`);
    };

    test("a match and the practice games", async ({ page }) => {
      await openHome(page);
      await openTab(page, "Practice");
      await take(page, "practice");
      await page.goto("/new-match");
      await take(page, "match-setup", 500);
      await page.getByRole("button", { name: "Someone here" }).click();
      await page.getByRole("button", { name: "Next" }).click();
      await page.getByRole("button", { name: "Next" }).click();
      await page.getByRole("button", { name: "Start Game" }).click();
      for (const score of [100, 60, 140, 85, 81, 45, 60, 100]) await enter(page, score);
      await take(page, "match");
      await page.getByRole("button", { name: /^Correct .* score of 60 at 3 darts/ }).click();
      await take(page, "match-correct");
    });

    test("a match's stats", async ({ page }) => {
      await openHome(page);
      await startMatch(page, "Someone here", { player2: "Sam" });
      await winLegAsPlayer1(page);
      await page.getByRole("button", { name: "View Match Stats" }).click();
      await take(page, "match-stats");
    });

    test("each practice game", async ({ page }) => {
      const press = async (...names: string[]) => {
        for (const name of names) await page.getByRole("button", { name, exact: true }).click();
      };
      await page.goto("/practice");
      await page.getByRole("button", { name: /^Start Round The Board/ }).click();
      await press("Miss", "Hit", "Miss", "Miss", "Hit", "Hit", "Miss", "Hit", "Miss");
      await take(page, "round-the-board", 780);
      await page.goto("/practice");
      await page.getByRole("button", { name: /^Start Bob's 27/ }).click();
      await press("1 hit", "2 hits", "0 hits", "1 hit");
      await take(page, "bobs-27", 780);
      await page.goto("/practice");
      await page.getByRole("button", { name: /^Start 121 Finish/ }).click();
      await press("Within 9", "Missed", "3 darts", "Within 6", "Within 9");
      await take(page, "121-finish", 780);
      await page.goto("/practice");
      await page.getByRole("button", { name: /^Start Cricket/ }).click();
      await press("Start");
      // Not a whole visit, as the bot's would be different each time.
      for (const [target, bed] of [["20", "Treble"], ["19", "Double"]] as const) {
        await page.getByRole("button", { name: new RegExp(`^${target}, `) }).click();
        await page.getByRole("dialog").getByRole("button", { name: new RegExp(`^${bed}`) }).click();
      }
      await take(page, "cricket", 780);
    });

    test("a tournament", async ({ page, api }) => {
      api.tournaments = [cup()];
      await page.goto(`/tournament?id=${ID}`);
      await expect(page.getByText("Live · Board 1")).toBeVisible();
      await take(page, "tournament");

      api.tournaments = [cup({ creatorSubject: "sub-alice" })];
      await page.reload();
      await expect(page.getByRole("heading", { name: "Manage Tournament" })).toBeVisible();
      await take(page, "tournament-boards", 600);
      await page.getByRole("button", { name: /^Quarter-finals: Dev P against Chris L/ }).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await take(page, "tournament-match", 640);

      await page.goto("/tournaments/new");
      await enterCode(page, TOURNAMENT_CODE);
      await page.getByRole("textbox", { name: "Tournament name" }).fill("Friday Knockout");
      await page.getByRole("combobox", { name: "Venue" }).fill("The Crown");
      await page.getByRole("combobox", { name: "Venue" }).press("Escape");
      await page.getByLabel("Date").fill(dateLimits(new Date()).max);
      await page.getByLabel("Time").fill("19:30");
      await page.getByRole("tab", { name: "Draw and scoring" }).click();
      await page.getByRole("region", { name: "Scoring" }).evaluate((section) => section.scrollIntoView({ block: "center" }));
      await take(page, "tournament-scoring", 640);
      await page.getByRole("button", { name: "Next" }).click();
      const player = page.getByRole("textbox", { name: "Player name" });
      for (const name of PLAYERS) {
        await player.fill(name);
        await player.press("Enter");
      }
      await take(page, "tournament-players", 600);
    });

    test("a tournament with groups", async ({ page, api }) => {
      const names = [["Chris L", "Priya S", "Sam W", "Jo B"], ["Dev P", "Alex M", "Rosa K", "Tom H"]];
      const results = Array(15).fill(null).fill({ top: 2, bottom: 1 }, 3, 7).fill({ top: 2, bottom: 0 }, 9, 12);
      const totals = Object.fromEntries([3, 4, 5, 6, 9, 10, 11].map((i) => [i, { top: [1002, 48 + i] as [number, number], bottom: [880, 54 + i] as [number, number] }]));
      api.tournaments = [groupsTournament({ tournamentId: ID, name: "Friday Groups", results }, { groups: names, totals })];
      await page.goto(`/tournament?id=${ID}`);
      await expect(page.getByRole("table", { name: "Group 2" })).toBeVisible();
      await take(page, "tournament-groups", 780);
    });

    test("a board", async ({ page, api }) => {
      const tournament = cup({ results: Array(7).fill(null), schedule: { 0: { state: "waiting", board: 1 } }, stats: {}, paired: {} });
      api.tournaments = [tournament];
      await page.goto(`/board#pair=${api.offerPairing(tournament, 1)}`);
      await expect(page.getByRole("button", { name: "Start Match" })).toBeVisible();
      await take(page, "board-next", 600);
    });

    test("a league", async ({ page, api }) => {
      api.leagues = [fakeLeague({ name: "Eastwick Darts", creatorSubject: "sub-bob", seasons: [season("live")] })];
      await page.goto("/leagues/eastwick");
      await expect(page.getByText("The Anchor").first()).toBeVisible();
      await take(page, "league", 505);

      api.leagues = [fakeLeague({ name: "Eastwick Darts", seasons: [season("live")] })];
      await page.goto("/leagues/eastwick?tab=fixtures");
      await page.getByRole("button", { name: /The Crown.*The Bell/ }).click();
      await expect(page.getByRole("heading", { name: "Enter Result", exact: true })).toBeVisible();
      for (let game = 0; game < 7; game++) await page.getByRole("button", { name: "One game more for The Crown" }).click();
      for (let game = 0; game < 5; game++) await page.getByRole("button", { name: "One game more for The Bell" }).click();
      await take(page, "league-result", 540);

      api.leagues = [fakeLeague({ name: "Eastwick Darts", seasons: [season("draft")] })];
      await page.goto(fixturesPath(api.leagues[0]!.leagueId, SEASON_ID));
      await expect(page.getByRole("form", { name: "Add a fixture" })).toBeVisible();
      await take(page, "league-fixtures", 640);

      api.leagues = [];
      await page.goto("/leagues/new");
      await enterCode(page, LEAGUE_CODE);
      await page.getByRole("textbox", { name: "League name" }).fill("Eastwick Darts");
      await expect(page.getByText("That address is free")).toBeAttached();
      await take(page, "league-details");
      await page.getByRole("button", { name: "Next" }).click();
      const team = page.getByRole("textbox", { name: "Team name" });
      for (const name of TEAMS) {
        await team.fill(name);
        await team.press("Enter");
      }
      await take(page, "league-teams", 500);
    });
  });
}
