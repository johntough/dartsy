import { expect, openHome, test } from "./fixtures";

// The head script runs under the enforced CSP: a violation would fail the test (browser.ts).
test("dark mode, turned on from the profile, stays on for the next visit and comes off again", async ({ page }) => {
  await openHome(page);
  const html = page.locator("html");
  await expect(html).not.toHaveClass(/\bdark\b/);

  await page.getByRole("button", { name: "Edit profile" }).click();
  const dark = page.getByRole("switch", { name: "Dark mode" });
  await dark.click();
  await expect(html).toHaveClass(/\bdark\b/);

  // Dark from the start of the next visit: the class is there before React has run.
  await page.goto("/");
  expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(true);
  await expect(page.getByRole("button", { name: "New Match" })).toBeVisible();
  await expect(html).toHaveClass(/\bdark\b/);

  await page.getByRole("button", { name: "Edit profile" }).click();
  await expect(dark).toBeChecked();
  await dark.click();
  await expect(html).not.toHaveClass(/\bdark\b/);
  await page.reload();
  await expect(html).not.toHaveClass(/\bdark\b/);
});

test("follows the device's dark mode, until the player chooses", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openHome(page);
  const html = page.locator("html");
  await expect(html).toHaveClass(/\bdark\b/);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html).not.toHaveClass(/\bdark\b/);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveClass(/\bdark\b/);
});

test.describe("signed out", () => {
  test.use({ signedIn: false });

  test("the welcome page has a switch, which the guides follow, and its header fits a small phone", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    const html = page.locator("html");
    const dark = page.getByRole("banner").getByRole("switch", { name: "Dark mode" });
    await expect(dark).toBeChecked();
    await dark.click();
    await expect(html).not.toHaveClass(/\bdark\b/);

    const size = page.viewportSize()!;
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 640 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `at ${width}`).toBeLessThanOrEqual(width);
      await expect(page.getByRole("banner").getByRole("button", { name: "Log in" })).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: test.info().outputPath(`header-${width}.png`), clip: { x: 0, y: 0, width, height: 200 } });
    }
    await page.setViewportSize(size);

    // Chosen now, so the device's own setting no longer counts.
    await page.getByRole("banner").getByRole("link", { name: "Guides" }).click();
    await page.getByRole("link", { name: "Run a league" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Run a league" })).toBeVisible();
    await page.reload();
    await expect(html).not.toHaveClass(/\bdark\b/);
  });
});
