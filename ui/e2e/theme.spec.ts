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
