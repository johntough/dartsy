import { vi } from "vitest";
import { FakeMatchEngine, MATCH_ENGINE_URL } from "@/test/fake-match-engine";
import { router } from "@/test/fake-router";

/*
 * Stand-ins for what the hooks and components talk to: match-engine (through @/lib/auth), Amplify's sign-in and Hub,
 * toasts, and Next's router (fake-router.ts). A test file mocks those modules with these, e.g.
 *
 *   vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);
 *
 * and calls resetFakes() in beforeEach. The contract tests (src/lib/*.contract.test.ts) check the real API's shapes;
 * this fake only has to answer the way it does, and fail when a test asks it to.
 */

export { ALICE, bobs27HistoryGame, cricketHistoryGame, FakeMatchEngine, finish121HistoryGame, MATCH_ENGINE_URL, historyMatch, roundTheBoardHistoryGame } from "@/test/fake-match-engine";
export { fakeTournament, FUTURE, tournamentInvitationCode, undrawnTournament } from "@/test/fake-tournaments";
export { draftSeason, fakeLeague, fakePlayOff, fakeResult, INVITATION_CODE, LEAGUE_ID, SEASON_ID } from "@/test/fake-leagues";
export { navigationModule, router } from "@/test/fake-router";

export const api = new FakeMatchEngine();

/** The Amplify session: the access token getAccessToken returns, or an error it throws (a session it can't refresh). */
export const session: { token: string | undefined; error?: Error } = { token: "token" };

export const authModule = {
  MATCH_ENGINE_URL,
  USER_CHANNEL: "dartsy-user",
  RELOAD_USER: "reloadUser",
  getAccessToken: async () => {
    if (session.error) throw session.error;
    return session.token;
  },
  authFetch: async (input: RequestInfo | URL, init?: RequestInit) => {
    if (session.error) throw session.error;
    return api.fetch(input, init);
  },
  openFetch: (input: string) => api.fetch(input),
  getIdToken: async () => {
    if (session.error) throw session.error;
    return session.token === undefined ? undefined : `id-${session.token}`;
  },
};

type HubCapsule = { channel: string; payload: { event: string; data?: unknown } };
type HubListener = (capsule: HubCapsule) => void;

/** Amplify's Hub: listeners per channel. Dispatches synchronously, as the real one does. */
export const hub = {
  listeners: new Map<string, Set<HubListener>>(),
  listen(channel: string, listener: HubListener): () => void {
    const set = hub.listeners.get(channel) ?? new Set();
    hub.listeners.set(channel, set);
    set.add(listener);
    return () => set.delete(listener);
  },
  dispatch(channel: string, payload: HubCapsule["payload"]): void {
    for (const listener of [...(hub.listeners.get(channel) ?? [])]) listener({ channel, payload });
  },
  count(channel: string): number {
    return hub.listeners.get(channel)?.size ?? 0;
  },
};

export const utilsModule = { Hub: hub };

export const amplifyAuthModule = {
  signInWithRedirect: vi.fn(async (options?: unknown) => void options),
  signOut: vi.fn(async () => {}),
};

export type Toast = { title?: string; description?: string; variant?: string };

/** Every toast shown, in order. */
export const toasts: Toast[] = [];

// One function for the whole run, as the real module's is: hooks list it in their effects' dependencies.
const toast = (props: Toast) => {
  toasts.push(props);
  return { id: String(toasts.length), dismiss: () => {}, update: () => {} };
};

export const toastModule = { toast, useToast: () => ({ toast, toasts: [], dismiss: () => {} }) };

export function resetFakes(): void {
  Object.assign(api, new FakeMatchEngine());
  session.token = "token";
  session.error = undefined;
  hub.listeners.clear();
  amplifyAuthModule.signInWithRedirect.mockReset().mockResolvedValue(undefined);
  amplifyAuthModule.signOut.mockReset().mockResolvedValue(undefined);
  toasts.length = 0;
  router.reset();
}
