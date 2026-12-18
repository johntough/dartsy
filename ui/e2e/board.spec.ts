import { fakeTournament, moveInSchedule, type FakeTournament } from "../src/test/fake-tournaments";
import { enter, expect, storeSession, test, winLegAsPlayer1 } from "./fixtures";
import { APP_URL } from "./settings";

/*
 * Board mode (/board): a device that nobody has signed in on, paired by the link in a QR code, scoring a board of a
 * tournament. Its states are covered by the component tests (src/components/board-screen.test.tsx); these are for what
 * only a browser shows: the link, the layout, the device's storage, and losing the connection.
 */

test.use({ signedIn: false });

const BOARD_URL = new URL("/board", APP_URL).toString();
const scored = (bestOf = 1): FakeTournament =>
  fakeTournament({
    players: ["Ann", "Bob", "Cat", "Dan"],
    scoring: { startingScore: 301, boardCount: 1 },
    format: { kind: "fixed", bestOf },
  });

test("a device pairs, scores its board's matches to the end and has nothing else to do", async ({ page, api }) => {
  const cup = scored();
  api.tournaments = [cup];
  const shot = (name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

  await page.goto(`/board#pair=${api.offerPairing(cup, 1)}`);
  await expect(page.getByRole("heading", { name: "Ann v Bob" })).toBeVisible();
  // The code isn't left in the address, nor in a refresh.
  await expect(page).toHaveURL(BOARD_URL);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Ann v Bob" })).toBeVisible();
  await expect(page).toHaveURL(BOARD_URL);
  await expect(page.getByRole("button", { name: "Start Match" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(page.getByRole("link")).toHaveCount(0);
  await shot("next");

  for (const [top, bottom] of [["Ann", "Bob"], ["Cat", "Dan"], ["Ann", "Cat"]] as const) {
    await expect(page.getByRole("heading", { name: `${top} v ${bottom}` })).toBeVisible();
    await page.getByRole("button", { name: "Start Match" }).click();
    await page.getByRole("button", { name: top, exact: true }).click();
    await expect(page.getByRole("button", { name: "Enter score" })).toBeInViewport({ ratio: 1 });
    await expect(page.getByText("Board 1", { exact: true })).toBeInViewport({ ratio: 1 });
    if (top === "Cat") await shot("scoring");
    await winLegAsPlayer1(page);
    await page.getByRole("alertdialog", { name: `Match won by ${top}!` }).getByRole("button").click();
    await page.getByRole("button", { name: "Next Match" }).click();
  }

  await expect(page.getByRole("heading", { name: "All games complete on this board" })).toBeVisible();
  await shot("complete");
  expect(cup.results).toEqual(Array(3).fill({ top: 1, bottom: 0 }));
});

test("a match carries on through a lost connection and a refresh, and its legs are saved once it's back", async ({ page, api, network }) => {
  const cup = scored(3);
  api.tournaments = [cup];
  await page.goto(`/board#pair=${api.offerPairing(cup, 1)}`);
  await page.getByRole("button", { name: "Start Match" }).click();
  await page.getByRole("button", { name: "Ann", exact: true }).click();

  await network.setOffline(true);
  await winLegAsPlayer1(page);
  await enter(page, 100);
  await expect(page.getByLabel("Ann legs won: 1")).toBeVisible();
  expect(cup.schedule![0]).toMatchObject({ legs: { top: 0, bottom: 0 } });
  await network.setOffline(false);
  await expect.poll(() => cup.schedule![0]).toMatchObject({ legs: { top: 1, bottom: 0 } });

  await page.reload();
  await expect(page.getByLabel("Ann legs won: 1")).toBeVisible();
  // Bob started the second leg, and the 100 was his.
  await expect(page.getByText("201", { exact: true })).toBeVisible();
});

test("stops when the organiser abandons its match", async ({ page, api }) => {
  const cup = scored();
  api.tournaments = [cup];
  await page.goto(`/board#pair=${api.offerPairing(cup, 1)}`);
  await page.getByRole("button", { name: "Start Match" }).click();
  await page.getByRole("button", { name: "Ann", exact: true }).click();
  await expect(page.getByRole("button", { name: "Enter score" })).toBeVisible();
  moveInSchedule(cup, 0, "hold");

  await winLegAsPlayer1(page);

  await expect(page.getByRole("heading", { name: "The organiser stopped this match" })).toBeVisible();
  expect(cup.results[0]).toBeNull();
});

test("on a device someone is signed in on, uses its board's token and leaves their session alone", async ({ page, context, api }) => {
  await storeSession(context);
  const cup = scored();
  api.tournaments = [cup];

  await page.goto(`/board#pair=${api.offerPairing(cup, 1)}`);

  await expect(page.getByRole("heading", { name: "Ann v Bob" })).toBeVisible();
  expect(api.requests.map(({ path, authorization }) => [path, authorization])).toEqual([
    ["/boards/pair", undefined],
    ["/board", `Board ${cup.tokens![1]}`],
  ]);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "New Match" })).toBeVisible();
});
