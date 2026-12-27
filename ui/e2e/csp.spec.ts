import { ALICE } from "../src/test/fake-match-engine";
import { answer, CORS, expect, openHome, storeSession, test, tokens } from "./fixtures";
import { APP_URL, COGNITO, MATCH_ENGINE_URL } from "./settings";

/*
 * The Content-Security-Policy (src/proxy.ts), enforced as in production. Every test fails on a violation (browser.ts),
 * so the match tests cover the game's screens and match-engine; these cover that the policy is really enforced, and the
 * requests only a sign-in makes: Amplify's to Cognito's OAuth endpoints and API.
 * Cognito and Google's own pages aren't the app's, so the tests stand in for them.
 */

test("is enforced, and blocks a script the page didn't put there", async ({ page, cspViolations }) => {
  // The page as an attacker might leave it, with an inline script without the nonce: e.g. stored and shown unescaped.
  await page.route(APP_URL, async (route) => {
    const response = await route.fetch();
    const html = (await response.text()).replace("</body>", "<script>window.injected = true</script></body>");
    await route.fulfill({ response, body: html });
  });

  const response = await page.goto("/");

  const headers = response!.headers();
  expect(headers["content-security-policy"]).toContain("script-src 'self' 'nonce-");
  expect(headers["content-security-policy-report-only"]).toBeUndefined();
  await expect(page.getByRole("button", { name: "New Match" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { injected?: boolean }).injected)).toBeUndefined();
  await expect.poll(() => cspViolations.map((v) => v.directive)).toContain("script-src-elem");
  // Expected here: cleared so the check after the test passes.
  cspViolations.length = 0;
});

// A request to Google for the font would fail the test, as one nothing answered.
test("the font is loaded from this site", async ({ page }) => {
  const font = page.waitForResponse((response) => response.url().endsWith(".woff2"));
  await page.goto("/privacy");
  expect(new URL((await font).url()).origin).toBe(new URL(APP_URL).origin);
  await page.evaluate(() => document.fonts.ready);
  const loaded = await page.evaluate(() => [...document.fonts].filter((face) => face.status === "loaded").map((face) => face.family.replaceAll('"', "")));
  expect(loaded).toContain("Inter Variable");
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain("Inter Variable");
});

test.describe("signed out", () => {
  test.use({ signedIn: false });

  test("signs in through Cognito with Google, and comes back signed in", async ({ page, context }) => {
    let authorize: URL | undefined;
    let exchange: URLSearchParams | undefined;
    const session = tokens();
    await answer(context, `https://${COGNITO.domain}`, (route) => {
      const url = new URL(route.request().url());
      // Cognito's sign-in page, which would send the user to Google and back: here it sends them straight back.
      if (url.pathname === "/oauth2/authorize") {
        authorize = url;
        const back = `${APP_URL}?code=e2e-code&state=${encodeURIComponent(url.searchParams.get("state")!)}`;
        return route.fulfill({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(back)})</script>` });
      }
      // Amplify swaps the code for tokens, from the app's page: connect-src must allow Cognito's domain.
      expect(url.pathname).toBe("/oauth2/token");
      exchange = new URLSearchParams(route.request().postData() ?? "");
      return route.fulfill({
        headers: CORS,
        json: {
          access_token: session.accessToken,
          id_token: session.idToken,
          refresh_token: session.refreshToken,
          token_type: "Bearer",
          expires_in: 3600,
        },
      });
    });

    await page.goto("/");
    await expect(page.getByText("Please log in to start playing.")).toBeVisible();
    await page.getByRole("main").getByRole("button", { name: "Login" }).click();

    await expect(page.getByRole("button", { name: "New Match" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit profile" })).toHaveText(ALICE.name);
    expect(Object.fromEntries(authorize!.searchParams)).toMatchObject({
      client_id: COGNITO.clientId,
      redirect_uri: APP_URL,
      response_type: "code",
      identity_provider: "Google",
      code_challenge_method: "S256",
    });
    expect(Object.fromEntries(exchange!)).toMatchObject({
      grant_type: "authorization_code",
      code: "e2e-code",
      client_id: COGNITO.clientId,
      redirect_uri: APP_URL,
    });
    expect(exchange!.get("code_verifier")).toBeTruthy();
  });

  test("refreshes an expired session through Cognito's API, and uses the new token", async ({ page, context }) => {
    await storeSession(context, tokens(-60));
    // Cognito's API, which Amplify calls to swap the refresh token for new tokens.
    let target: string | undefined;
    const fresh = tokens();
    await answer(context, `https://cognito-idp.${COGNITO.region}.amazonaws.com`, (route) => {
      target = route.request().headers()["x-amz-target"];
      return route.fulfill({
        headers: { ...CORS, "content-type": "application/x-amz-json-1.1" },
        body: JSON.stringify({
          AuthenticationResult: { AccessToken: fresh.accessToken, IdToken: fresh.idToken, ExpiresIn: 3600, TokenType: "Bearer" },
        }),
      });
    });
    const profileRequest = page.waitForRequest(`${MATCH_ENGINE_URL}/user/me`);

    await openHome(page);

    expect(target).toMatch(/^AWSCognitoIdentityProviderService\.(GetTokensFromRefreshToken|InitiateAuth)$/);
    expect((await profileRequest).headers()["authorization"]).toBe(`Bearer ${fresh.accessToken}`);
  });
});
