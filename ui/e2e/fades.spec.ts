import type { Page } from "@playwright/test";
import { expect, openHome, test } from "./fixtures";

/*
 * What fades in does so once. Tailwind's duration-* also gives an element a transition on every property, and in
 * Safari (WebKit) a style changing midway through the fade then starts a transition on each frame of it: the element
 * faded out and in again several times over. Those elements need transition-none too.
 */

/** Records the transitions that start on the scores and dialogs. Nothing else here reads their styles. */
async function watchTransitions(page: Page) {
  await page.addInitScript(() => {
    const started: string[] = [];
    Object.assign(window, { transitionsStarted: started });
    document.addEventListener("transitionrun", (event) => {
      if ((event.target as Element).matches("p.animate-in, [role=alertdialog]")) started.push(event.propertyName);
    });
  });
}
const transitionsStarted = (page: Page) =>
  page.evaluate(() => (window as unknown as { transitionsStarted: string[] }).transitionsStarted);

test("a score and a dialog fade in once, even if something changes meanwhile", async ({ page }) => {
  await watchTransitions(page);
  await openHome(page);
  for (const name of ["New Match", "Local 2 Player Game", "Next", "Next"]) {
    await page.getByRole("button", { name }).click();
  }

  // In the page, to be quick enough: a visit entered while the scores are still fading in (300 ms).
  await page.evaluate(async () => {
    const button = (name: string) =>
      [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name || b.ariaLabel === name);
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    button("Start Game")!.click();
    while (!button("Enter score")) await wait(5);
    await wait(100);
    for (const name of ["6", "0", "Enter score"]) {
      button(name)!.click();
      await wait(10);
    }
  });
  await expect(page.getByText("441", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "End Game" }).evaluate(async (button: HTMLElement) => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    button.click();
    while (!document.querySelector("[role=alertdialog]")) await wait(5);
    await wait(50);
    document.querySelector<HTMLElement>("[role=alertdialog]")!.style.color = "rgb(1, 2, 3)";
  });
  // Longer than both fades.
  await page.waitForTimeout(500);

  expect(await transitionsStarted(page)).toEqual([]);
});
