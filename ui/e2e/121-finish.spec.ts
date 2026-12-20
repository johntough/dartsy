import { expect, openHome, openTab, test } from "./fixtures";

/*
 * 121 Finish as a player uses it, on each device. The rules are tested in src/lib/finish-121.test.ts, the screens in
 * src/app/app.test.tsx.
 */

test("plays a few attempts, survives a refresh, and is finished early, saved and in its history", async ({ page, api }) => {
  await openHome(page);
  await openTab(page, "Practice");
  await page.getByRole("button", { name: "Start 121 Finish" }).click();

  const enter = (result: string) => page.getByRole("button", { name: result, exact: true }).click();
  const aimingAt = (target: number) => expect(page.getByRole("group", { name: `How your attempt at ${target} went` })).toBeVisible();
  await aimingAt(121);
  // Every button on screen at once, with no scrolling.
  for (const name of ["3 darts", "Within 6", "Within 9", "Missed", "Undo", "Finish"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  }

  await enter("Missed");
  await enter("Within 9");
  await enter("3 darts");
  await aimingAt(123);
  await page.screenshot({ path: test.info().outputPath("playing.png") });

  await page.reload();
  await aimingAt(123);
  await enter("Missed");
  await aimingAt(122);
  await enter("Finish");
  const question = page.getByRole("alertdialog", { name: "Finish the game?" });
  await expect(question).toContainText("Your highest checkout is 122, in 3 attempts.");
  await question.getByRole("button", { name: "Finish" }).click();

  await expect(page.getByText("Game finished")).toBeVisible();
  await expect(page.getByRole("button", { name: "Play Again" })).toBeEnabled();
  expect(api.finish121Games).toEqual([{ gameId: expect.any(String), attempts: [0, 9, 3, 0] }]);
  await page.screenshot({ path: test.info().outputPath("result.png") });

  await page.getByRole("button", { name: "View History" }).click();
  await expect(page).toHaveURL(/\/stats\/121-finish$/);
  await expect(page.getByRole("button", { name: /personal best ?122 ?3 attempts/ })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("history.png") });
  await page.getByRole("button", { name: /personal best/ }).click();
  await expect(page.getByRole("table", { name: "Target and result of each attempt" }).getByRole("row")).toHaveCount(5);
});
