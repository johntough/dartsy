import { GUIDES } from "../src/lib/guides";
import { HOME_TITLE } from "../src/lib/site";
import { expect, test } from "./fixtures";

/* What search engines and link previews are given: the server's own HTML, and what the home page shows before it knows who's signed in. */

const SITE = "https://www.dartsy.co.uk";

test.describe("without running scripts", () => {
  test.use({ signedIn: false, javaScriptEnabled: false });

  test("the welcome page is all there", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(HOME_TITLE);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Play darts. Run tournaments. Manage leagues.");
    await expect(page.getByRole("link", { name: GUIDES.league.title })).toHaveAttribute("href", GUIDES.league.path);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", SITE);
    const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
    expect(data["@graph"]).toContainEqual(expect.objectContaining({ "@type": "WebSite", name: "Dartsy", url: `${SITE}/` }));
  });

  test("a guide has its own title, address and link preview", async ({ page }) => {
    const { path, searchTitle, description } = GUIDES.league;
    await page.goto(path);
    await expect(page).toHaveTitle(`${searchTitle} | Dartsy`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", SITE + path);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", SITE + path);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", `${searchTitle} | Dartsy`);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", description);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", `${SITE}/images/dart.png`);
  });

  test("the app's screens ask not to be listed, and what's in the sitemap doesn't", async ({ page, request }) => {
    for (const path of ["/leagues", "/tournament", "/practice/cricket", "/leagues/eastwick", "/board", "/privacy", "/terms"]) {
      await page.goto(path);
      await expect(page.locator('meta[name="robots"]'), path).toHaveAttribute("content", /noindex/);
    }
    const sitemap = await (await request.get("/sitemap.xml")).text();
    for (const [, url] of sitemap.matchAll(/<loc>(.*?)<\/loc>/g)) {
      await page.goto(new URL(url!).pathname);
      await expect(page.locator('meta[name="robots"]'), url).toHaveAttribute("content", "index");
    }
  });
});

test("a player opening the app sees the logo, not the welcome page, until it's known who they are", async ({ page, api }) => {
  void api;
  let answerNow = () => {};
  const held = new Promise<void>((resolve) => (answerNow = resolve));
  await page.route("**/user/me", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/");
  await expect(page.getByRole("status", { name: "Opening Dartsy" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Log in with Google" })).toBeHidden();
  answerNow();
  await expect(page.getByRole("button", { name: "New Match" })).toBeVisible();
});
