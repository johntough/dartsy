/*
 * Subscribing to one channel of the AppSync Event API (spec: tournament-live-viewing, D1, D2, D13), over its WebSocket
 * protocol: connect to wss://<realtime host>/event/realtime with the user's ID token, subscribe, and pass each event
 * on. A connection that drops, or goes quiet past its timeout, is made again after a jittered, growing wait, and
 * subscribed again; `onOpen` says so each time, so whoever is watching reads what they may have missed.
 */

/** The Event API's two hosts, as DartsyTournamentService outputs them. */
export interface LiveEventHosts {
  httpHost: string;
  realtimeHost: string;
}

/** The parts of a WebSocket this needs: the browser's, or a fake. */
export interface LiveSocket {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((message: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
}

export interface SubscribeOptions {
  hosts: LiveEventHosts;
  channel: string;
  /** The signed-in user's ID token (an Event API doesn't take access tokens), or undefined if there's none. */
  idToken: () => Promise<string | undefined>;
  /** Each event published to the channel, parsed from its JSON. */
  onEvent: (event: unknown) => void;
  /** Subscribed: at first, and again after each reconnection. */
  onOpen: () => void;
  /** The connection dropped, or couldn't be made: trying again. */
  onLost: () => void;
  connect?: (url: string, protocols: string[]) => LiveSocket;
  random?: () => number;
}

/** The wait before the first reconnection, doubling to at most MAX_RETRY_MS, each one somewhere in its second half. */
export const FIRST_RETRY_MS = 1000;
export const MAX_RETRY_MS = 30_000;
/** Until the server says how long it may stay quiet: AppSync's is 5 minutes, with a keep-alive every minute. */
export const DEFAULT_TIMEOUT_MS = 300_000;

const SUBSCRIPTION_ID = "live";

/** Base64url of the JSON, without padding, as the protocol puts the authorization in a subprotocol. */
export function encodeHeader(value: object): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  // Base64 only pads at the end.
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** The wait before reconnection `attempt` (1 for the first). */
export function retryMs(attempt: number, random: () => number): number {
  const most = Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** (attempt - 1));
  return most / 2 + (random() * most) / 2;
}

// A WebSocket's handlers are given an event, which these don't need.
const browserSocket = (url: string, protocols: string[]): LiveSocket => new WebSocket(url, protocols) as unknown as LiveSocket;

/** Subscribes until the returned function is called. */
export function subscribeLive(options: SubscribeOptions): () => void {
  const { hosts, channel, idToken, onEvent, onOpen, onLost, connect = browserSocket, random = Math.random } = options;
  let isStopped = false;
  let socket: LiveSocket | undefined;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let quiet: ReturnType<typeof setTimeout> | undefined;

  // Never once stopped: stop() lets go of the socket before closing it, and open() checks after reading the token.
  const reconnect = () => {
    // Tidiness: the last connection's timer only ever closes its own socket.
    // Stryker disable next-line all
    clearTimeout(quiet);
    failures += 1;
    onLost();
    retry = setTimeout(() => void open(), retryMs(failures, random));
  };

  const open = async () => {
    let token: string | undefined;
    try {
      token = await idToken();
    } catch (error) {
      console.error("Couldn't read the session for live viewing", error);
    }
    if (isStopped) return;
    if (token === undefined) {
      reconnect();
      return;
    }
    const authorization = { host: hosts.httpHost, Authorization: token };
    const current = connect(`wss://${hosts.realtimeHost}/event/realtime`, [
      "aws-appsync-event-ws",
      `header-${encodeHeader(authorization)}`,
    ]);
    socket = current;
    let timeoutMs = DEFAULT_TIMEOUT_MS;
    // Closing a socket that's gone quiet, or never opened: its close event then reconnects.
    const expectWithin = (ms: number) => {
      clearTimeout(quiet);
      quiet = setTimeout(() => current.close(), ms);
    };
    expectWithin(timeoutMs);
    current.onopen = () => current.send(JSON.stringify({ type: "connection_init" }));
    current.onmessage = ({ data }) => {
      let message: { type?: unknown; connectionTimeoutMs?: unknown; event?: unknown };
      try {
        message = JSON.parse(String(data));
      } catch {
        return;
      }
      expectWithin(timeoutMs);
      switch (message.type) {
        case "connection_ack":
          if (typeof message.connectionTimeoutMs === "number") timeoutMs = message.connectionTimeoutMs;
          expectWithin(timeoutMs);
          current.send(JSON.stringify({ type: "subscribe", id: SUBSCRIPTION_ID, channel, authorization }));
          break;
        case "subscribe_success":
          failures = 0;
          onOpen();
          break;
        case "data":
          // Each event is a string of JSON: one, or a batch.
          for (const event of Array.isArray(message.event) ? message.event : [message.event]) {
            try {
              onEvent(JSON.parse(String(event)));
            } catch (error) {
              console.error("Couldn't read a live event", error);
            }
          }
          break;
        case "subscribe_error":
        case "connection_error":
        case "error":
          console.error("The live connection was refused", message);
          current.close();
          break;
      }
    };
    current.onerror = () => current.close();
    current.onclose = () => {
      if (socket !== current) return;
      socket = undefined;
      reconnect();
    };
  };

  void open();
  return () => {
    isStopped = true;
    // Tidiness: either timer firing now finds nothing to do (open() checks isStopped; the socket is let go of below).
    // Stryker disable next-line all
    clearTimeout(retry);
    // Stryker disable next-line all
    clearTimeout(quiet);
    const last = socket;
    socket = undefined;
    last?.close();
  };
}
