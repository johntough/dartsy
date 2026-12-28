import { enter, expect, openHome, startMatch, test, winLegAsPlayer1 } from "./fixtures";

/*
 * A match as a player plays one, on each device: the screens fit, the scores add up, the match is saved, and it
 * survives a refresh and a lost connection. The rules themselves are tested in src/lib and src/hooks.
 */

test("plays a match to the end, with the keypad in view throughout", async ({ page, api }) => {
  await openHome(page);
  await startMatch(page, "Someone here", { player2: "Bob" });
  await expect(page.getByLabel("Bob legs won: 0")).toBeVisible();

  const keypad = [page.getByRole("button", { name: "1", exact: true }), page.getByRole("button", { name: "Enter score" })];
  for (const key of keypad) await expect(key).toBeInViewport({ ratio: 1 });

  await enter(page, 180);
  await expect(page.getByText("121", { exact: true })).toBeVisible();
  await enter(page, 60);
  await enter(page, 122); // leaves -1: bust
  // From 121 a bust may have had a dart at a double (say 60, 11, then one at the bull): asked, and 1 it was.
  const doubles = page.getByRole("alertdialog", { name: "Darts at a double" });
  await doubles.getByRole("button", { name: "1", exact: true }).click();
  await expect(doubles).toBeHidden();
  await enter(page, 60);
  for (const key of keypad) await expect(key).toBeInViewport({ ratio: 1 });

  await enter(page, 121);
  const checkout = page.getByRole("alertdialog", { name: "Checkout Successful!" });
  await checkout.getByRole("button", { name: "3 Darts" }).click();

  const winner = page.getByRole("alertdialog", { name: "Match won by Alice!" });
  await expect(winner).toBeVisible();
  await expect.poll(() => api.matches.get("m1")?.matchStatus).toBe("COMPLETED");
  // The leg, as the match history keeps it.
  expect(api.matches.get("m1")?.legs).toEqual([
    {
      starter: "initiator",
      winner: "initiator",
      checkoutDarts: 3,
      initiator: [180, 0, 121],
      challenged: [60, 60],
      dartsAtDouble: { initiator: 2, challenged: 0 },
    },
  ]);
  await winner.getByRole("button", { name: "View Match Stats" }).click();

  await expect(page.getByText("Match Statistics")).toBeVisible();
  // Alice: 180, a bust and the 121 checkout, all in her first three visits (301 in 9 darts). Bob: 60 and 60 in 6.
  const firstNine = page.getByText("First 9 average", { exact: true }).locator("..");
  await expect(firstNine).toContainText("100.33");
  await expect(firstNine).toContainText("60.00");
  // Alice: the double missed in the bust and the one that won the leg. Bob never had a dart at a double.
  const checkoutPercentage = page.getByText("Checkout %", { exact: true }).locator("..");
  await expect(checkoutPercentage).toContainText("50.0% (1/2)");
  await expect(checkoutPercentage).toContainText("-");
  await page.getByRole("button", { name: "Back to Home" }).click();
  await expect(page.getByRole("button", { name: "New Match" })).toBeVisible();
});

test("comes back after a refresh mid-leg, with the same scores and thrower", async ({ page, api }) => {
  await openHome(page);
  await startMatch(page, "Someone here", { player2: "Bob" });
  await enter(page, 100);
  await enter(page, 45);

  await page.reload();

  const visit = (player: string, score: number, darts: number) =>
    page.getByRole("button", { name: `Correct ${player}'s score of ${score} at ${darts} darts` });
  await expect(visit("Alice", 100, 3)).toBeVisible();
  await expect(visit("Bob", 45, 3)).toBeVisible();
  await expect(page.getByText("201", { exact: true })).toBeVisible();
  await expect(page.getByText("256", { exact: true })).toBeVisible();
  // Alice's turn again: their visit is the one that lands.
  await enter(page, 101);
  await expect(visit("Alice", 101, 6)).toBeVisible();
  // Nothing finished a leg, so nothing was saved: the browser's copy is what came back.
  expect(api.saves()).toEqual([]);
});

test("saves a leg finished offline once the browser is back online", async ({ page, network, api }) => {
  await openHome(page);
  await startMatch(page, "Someone here", { legs: 3 });

  await network.setOffline(true);
  await winLegAsPlayer1(page);
  await expect(page.getByLabel(/^Alice legs won:/)).toHaveText("1");
  expect(api.saves()).toEqual([]);

  await network.setOffline(false);

  await expect.poll(() => api.saves().length).toBe(1);
  expect(api.saves()[0].initiatorUserMatchState.legsWon).toBe(1);
});
