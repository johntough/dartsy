import { expect, openHome, openTab, test } from "./fixtures";

/*
 * Bob's 27 as a player uses it, on each device. The rules are tested in src/lib/bobs-27.test.ts, the screens in
 * src/app/app.test.tsx.
 */

test("plays to the bullseye, survives a refresh, and is graded, saved and in its history", async ({ page, api }) => {
  await openHome(page);
  await openTab(page, "Practice");
  await expect(page.getByRole("button", { name: "Start Round The Board" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("practice.png") });
  await page.getByRole("button", { name: "Start Bob's 27" }).click();

  const board = page.getByRole("img", { name: /^Dartboard/ });
  const enter = (hits: string) => page.getByRole("button", { name: hits, exact: true }).click();
  await expect(board).toHaveAccessibleName("Dartboard: aiming at double 1");
  // Board and buttons all on screen at once, with no scrolling.
  for (const name of ["0 hits", "1 hit", "2 hits", "3 hits", "Undo"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  await expect(board).toBeInViewport({ ratio: 1 });

  await enter("2 hits");
  await enter("0 hits");
  await enter("1 hit");
  await expect(board).toHaveAccessibleName("Dartboard: aiming at double 4");
  await page.screenshot({ path: test.info().outputPath("playing.png") });

  await page.reload();
  await expect(board).toHaveAccessibleName("Dartboard: aiming at double 4");
  for (let double = 4; double <= 20; double++) await enter("1 hit");
  await expect(board).toHaveAccessibleName("Dartboard: aiming at the bullseye");
  await page.screenshot({ path: test.info().outputPath("bullseye.png") });
  await enter("1 hit");
  const question = page.getByRole("alertdialog", { name: "Finish the game?" });
  await expect(question).toContainText("1 hit at the bullseye: you finish on 491.");
  await question.getByRole("button", { name: "Finish" }).click();

  await expect(page.getByText("Game complete!")).toBeVisible();
  await expect(page.getByText(/^You scored/)).toHaveText("You scored 491");
  await expect(page.getByText("Strong")).toBeVisible();
  await expect(page.getByRole("button", { name: "Play Again" })).toBeEnabled();
  expect(api.bobs27Games).toEqual([{ gameId: expect.any(String), hitsPerDouble: [2, 0, ...Array(19).fill(1)] }]);
  await page.screenshot({ path: test.info().outputPath("result.png") });

  await page.getByRole("button", { name: "View History" }).click();
  await expect(page).toHaveURL(/\/stats\/bobs-27$/);
  await expect(page.getByRole("button", { name: /personal best 491/ })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("history.png") });
  await page.getByRole("button", { name: /personal best 491/ }).click();
  await expect(page.getByRole("table", { name: "Hits, points and score in each round" }).getByRole("row")).toHaveCount(22);
});
