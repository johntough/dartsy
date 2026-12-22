import { randomBytes } from "node:crypto";
import { storeSession, test as checked } from "../e2e/browser";
import { STACK } from "./settings";

/*
 * The full-stack tests' fixtures, on top of the checks every browser test gets (e2e/browser.ts). Requests go to the
 * real match-engine (through the local gateway's JWT authorizer), allowed through by playwright.stack.config.ts; each
 * test signs in as a new player, so tests never share data, and the stack can be reused between runs.
 */

export { enter, expect, openHome, openTab, startMatch, winLegAsPlayer1 } from "../e2e/browser";

export interface Player {
  sub: string;
  name: string;
  email: string;
}

/** A new player, signed in at the stand-in for Cognito (fake-cognito/server.mjs), in these Cognito groups. */
export async function newPlayer(groups: string[] = []): Promise<Player & Parameters<typeof storeSession>[1]> {
  const id = randomBytes(3).toString("hex");
  const name = `Player ${id}`;
  const email = `player-${id}@example.test`;
  const response = await fetch(`${STACK.fakeCognito}/e2e/users`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, email, groups }),
  });
  if (!response.ok) throw new Error(`Creating a player failed: ${response.status}`);
  const tokens = (await response.json()) as {
    sub: string;
    username: string;
    accessToken: string;
    idToken: string;
    refreshToken: string;
  };
  return { ...tokens, name, email, clientId: STACK.clientId };
}

export const test = checked.extend<{ player: Player }>({
  player: [
    async ({ context, cspViolations }, use) => {
      void cspViolations;
      const player = await newPlayer();
      await storeSession(context, player);
      await use(player);
    },
    { auto: true },
  ],
});
