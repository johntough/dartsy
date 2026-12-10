import { newPlayer } from "./fixtures";
import { STACK } from "./settings";

/*
 * Waits until the stack answers end to end: the app, and a signed-in request through the gateway's authorizer to
 * match-engine, which registers the player through the stand-in's userInfo and DynamoDB. Containers report "started"
 * well before that.
 */
export default async function waitForStack(): Promise<void> {
  const deadline = Date.now() + 180_000;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const app = await fetch(STACK.appUrl);
      if (!app.ok) throw new Error(`app: ${app.status}`);
      const player = await newPlayer();
      const me = await fetch(`${STACK.matchEngine}/user/me`, {
        method: "PUT",
        headers: { authorization: `Bearer ${player.accessToken}` },
      });
      if (me.ok) return;
      throw new Error(`PUT /user/me: ${me.status} ${await me.text()}`);
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error(`The stack didn't come up within 3 minutes (last: ${last}). Is docker-compose.e2e.yaml running?`);
}
