import { startLimits } from "../src/lib/league-setup";
import { formatDate } from "../src/lib/fixtures";
import { expect, test } from "./fixtures";

/*
 * Setting up a league as its creator does, on each device: a league, its first season, its fixtures, and going live.
 * Reached by URL, as nothing in the app links to it yet. What each screen shows is tested in src/components/
 * league-*.test.tsx; the rules in league-service.
 */

/** `days` after a date. */
const after = (date: string, days: number) => new Date(Date.parse(date) + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

test("creates a two-division league and a season, adds fixtures on two dates, moves one, and goes live", async ({ page, api }) => {
  await page.goto("/leagues/new");
  await page.getByRole("textbox", { name: "League name" }).fill("Eastwick & District Darts");
  await expect(page.getByRole("textbox", { name: "Web address" })).toHaveValue("eastwick-and-district-darts");
  await page.getByRole("textbox", { name: "Web address" }).fill("Eastwick");
  await expect(page.getByText("That address is free")).toBeAttached();
  await page.getByRole("textbox", { name: /^Description/ }).fill("Monday night darts across Eastwick and district.");
  await page.getByRole("tab", { name: "2" }).click();
  await page.screenshot({ path: test.info().outputPath("details.png") });
  await page.getByRole("button", { name: "Next" }).click();

  // On the device's keyboard: Enter adds each team and keeps the keyboard up.
  const team = page.getByRole("textbox", { name: "Team name" });
  const add = async (...names: string[]) => {
    for (const name of names) {
      await team.pressSequentially(name);
      await team.press("Enter");
    }
  };
  await add("Crown A", "Railway Arms", "Black Horse", "Fox & Hounds");
  await expect(team).toBeFocused();
  await page.getByRole("tab", { name: "Division 2" }).click();
  await add("The Anchor", "White Swan", "Star Inn");
  await page.screenshot({ path: test.info().outputPath("teams.png") });
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("First to 7. A 6–6 draw is possible.")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("format.png") });
  await page.getByRole("button", { name: "Create League" }).click();

  await page.getByRole("textbox", { name: "Season name" }).fill("Winter 2026/27");
  await page.getByRole("button", { name: "Next" }).click();
  await page.screenshot({ path: test.info().outputPath("season-teams.png") });
  await page.getByRole("button", { name: "Next" }).click();
  const start = startLimits(new Date()).min;
  await page.getByLabel("Start date").fill(start);
  await page.getByRole("button", { name: "Create Season" }).click();

  await expect(page).toHaveURL(/\/leagues\/season\/fixtures\?id=[0-9a-f-]{36}&season=[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Winter 2026/27 Fixtures" })).toBeVisible();
  const addFixture = async (home: string, away: string) => {
    await page.getByRole("combobox", { name: "Home team" }).selectOption(home);
    await page.getByRole("combobox", { name: "Away team" }).selectOption(away);
    await page.getByRole("button", { name: "Add fixture" }).click();
  };
  await addFixture("Crown A", "Railway Arms");
  await addFixture("Black Horse", "Fox & Hounds");
  await page.getByLabel("Date").fill(after(start, 7));
  await addFixture("Fox & Hounds", "Crown A");
  await expect(page.getByRole("region", { name: formatDate(start) }).getByRole("listitem")).toHaveCount(2);

  // A refresh, or a phone that dropped the page, loses nothing.
  await page.reload();
  await expect(page.getByRole("region", { name: formatDate(after(start, 7)) }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByText("Unsaved changes to Division 1.")).toBeVisible();

  await page.getByRole("button", { name: `Move day: ${formatDate(after(start, 7))}` }).click();
  await page.getByLabel("New date").fill(after(start, 14));
  await page.getByRole("button", { name: "Move 1 Fixture" }).click();
  await expect(page.getByRole("region", { name: formatDate(after(start, 14)) })).toContainText("Fox & Hounds v Crown A");
  await page.screenshot({ path: test.info().outputPath("editor.png") });
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("To go live, add fixtures to Division 2.")).toBeVisible();

  await page.getByRole("tab", { name: "Division 2" }).click();
  await addFixture("The Anchor", "Star Inn");
  await page.getByRole("button", { name: "Go live" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Go Live" }).click();
  await expect(page.getByText("This season is live, so only its dates can change.")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("live.png") });
  expect(api.leagues[0]).toMatchObject({ address: "eastwick", seasons: [{ status: "live" }] });
  expect(api.leagues[0]!.seasons[0]!.divisions.map(({ fixtures }) => fixtures.length)).toEqual([3, 1]);
});

test("fits a small phone, with the longest names and five divisions", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/leagues/new");
  await page.getByRole("textbox", { name: "League name" }).fill("The Eastwick and District Monday Darts L");
  await page.getByRole("tab", { name: "5" }).click();
  const fits = () => page.evaluate(() => [...document.querySelectorAll("main, main div")].every((element) => element.scrollWidth <= element.clientWidth + 1 || getComputedStyle(element).overflowX === "hidden"));
  expect(await fits()).toBe(true);
  await page.screenshot({ path: test.info().outputPath("details.png") });
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("textbox", { name: "Team name" }).fill("Eastwick Working Mens Club B W");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("button", { name: /^Remove/ })).toBeInViewport();
  expect(await fits()).toBe(true);
  await page.screenshot({ path: test.info().outputPath("teams.png") });
});
