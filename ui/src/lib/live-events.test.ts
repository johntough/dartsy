import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_TIMEOUT_MS,
  FIRST_RETRY_MS,
  type LiveSocket,
  MAX_RETRY_MS,
  type SubscribeOptions,
  encodeHeader,
  retryMs,
  subscribeLive,
} from "@/lib/live-events";

const HOSTS = { httpHost: "abc.appsync-api.eu-west-2.amazonaws.com", realtimeHost: "abc.appsync-realtime-api.eu-west-2.amazonaws.com" };
const CHANNEL = "/live/t-1/4";

/** A WebSocket the test drives: what was sent, and what the server says. */
class FakeSocket implements LiveSocket {
  sent: Record<string, unknown>[] = [];
  isClosed = false;
  onopen: (() => void) | null = null;
  onmessage: ((message: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(
    readonly url: string,
    readonly protocols: string[],
  ) {}

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    if (this.isClosed) return;
    this.isClosed = true;
    this.onclose?.();
  }
  /** The server's side. */
  say(message: unknown) {
    this.onmessage?.({ data: typeof message === "string" ? message : JSON.stringify(message) });
  }
  /** Opened, acknowledged and subscribed. */
  accept(connectionTimeoutMs = 300_000) {
    this.onopen?.();
    this.say({ type: "connection_ack", connectionTimeoutMs });
    this.say({ type: "subscribe_success", id: "live" });
  }
}

let sockets: FakeSocket[];
let events: unknown[];
let opens: number;
let losses: number;
let token: string | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  sockets = [];
  events = [];
  opens = 0;
  losses = 0;
  token = "id-token";
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function subscribe(change: Partial<SubscribeOptions> = {}) {
  return subscribeLive({
    hosts: HOSTS,
    channel: CHANNEL,
    idToken: async () => token,
    onEvent: (event) => events.push(event),
    onOpen: () => opens++,
    onLost: () => losses++,
    connect: (url, protocols) => {
      const socket = new FakeSocket(url, protocols);
      sockets.push(socket);
      return socket;
    },
    random: () => 0.5,
    ...change,
  });
}

/** Lets the token be read and the socket made. */
const settle = () => vi.advanceTimersByTimeAsync(0);
const latest = () => sockets.at(-1)!;

describe("encodeHeader", () => {
  it("is base64url of the JSON, without padding", () => {
    const value = { host: "h", Authorization: "a?b>c" };
    const encoded = encodeHeader(value);
    expect(encoded).not.toMatch(/[+/=]/);
    expect(JSON.parse(Buffer.from(encoded, "base64url").toString())).toEqual(value);
    expect(encodeHeader({ a: "ü>?" })).toBe(Buffer.from(JSON.stringify({ a: "ü>?" })).toString("base64url"));
  });
});

describe("retryMs", () => {
  it("doubles from a second to half a minute, somewhere in the second half of each", () => {
    expect([1, 2, 3, 6, 9].map((attempt) => retryMs(attempt, () => 0))).toEqual([500, 1000, 2000, 15_000, 15_000]);
    expect([1, 2, 6, 9].map((attempt) => retryMs(attempt, () => 1))).toEqual([1000, 2000, 30_000, 30_000]);
    expect(FIRST_RETRY_MS).toBe(1000);
    expect(MAX_RETRY_MS).toBe(30_000);
  });
});

describe("subscribeLive (tournament-live-viewing, D2, D13)", () => {
  it("connects with the ID token in its subprotocol, then subscribes to the channel with it", async () => {
    subscribe();
    await settle();

    const socket = latest();
    expect(socket.url).toBe(`wss://${HOSTS.realtimeHost}/event/realtime`);
    const authorization = { host: HOSTS.httpHost, Authorization: "id-token" };
    expect(socket.protocols).toEqual(["aws-appsync-event-ws", `header-${encodeHeader(authorization)}`]);

    socket.onopen!();
    expect(socket.sent).toEqual([{ type: "connection_init" }]);
    socket.say({ type: "connection_ack", connectionTimeoutMs: 300_000 });
    expect(socket.sent[1]).toEqual({ type: "subscribe", id: "live", channel: CHANNEL, authorization });
    expect(opens).toBe(0);
    socket.say({ type: "subscribe_success", id: "live" });
    expect(opens).toBe(1);
  });

  it("passes on each event, one or a batch, and skips one it can't read", async () => {
    subscribe();
    await settle();
    latest().accept();

    latest().say({ type: "data", id: "live", event: JSON.stringify({ type: "stopped", attempt: 9 }) });
    latest().say({ type: "data", id: "live", event: ['{"n":1}', "not json", '{"n":2}'] });
    latest().say("not json either");
    latest().say({ type: "ka" });

    expect(events).toEqual([{ type: "stopped", attempt: 9 }, { n: 1 }, { n: 2 }]);
    expect(console.error).toHaveBeenCalledWith("Couldn't read a live event", expect.any(SyntaxError));
  });

  it("connects again after a drop, waiting longer each time, and says it's open once subscribed again", async () => {
    subscribe();
    await settle();
    latest().accept();
    expect(opens).toBe(1);

    latest().close();
    expect(losses).toBe(1);
    await vi.advanceTimersByTimeAsync(retryMs(1, () => 0.5) - 1);
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets).toHaveLength(2);

    // Refused this time: waits twice as long.
    latest().onerror!();
    expect(losses).toBe(2);
    await vi.advanceTimersByTimeAsync(retryMs(2, () => 0.5) - 1);
    expect(sockets).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets).toHaveLength(3);

    // Subscribed: the next drop starts from the shortest wait again.
    latest().accept();
    expect(opens).toBe(2);
    latest().close();
    await vi.advanceTimersByTimeAsync(retryMs(1, () => 0.5));
    expect(sockets).toHaveLength(4);
  });

  it("gives up on a connection that goes quiet past the server's timeout, each message putting it off, and connects again", async () => {
    subscribe();
    await settle();
    const socket = latest();
    socket.accept(10_000);

    for (const message of [{ type: "ka" }, { type: "data", event: "{}" }, { type: "subscribe_success" }]) {
      await vi.advanceTimersByTimeAsync(9_999);
      socket.say(message);
      expect(socket.isClosed, message.type).toBe(false);
    }
    await vi.advanceTimersByTimeAsync(9_999);
    expect(socket.isClosed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(socket.isClosed).toBe(true);
    expect(losses).toBe(1);
  });

  it("gives up on a connection that never opens, or never answers once it has", async () => {
    subscribe();
    await settle();
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS - 1);
    expect(sockets[0]!.isClosed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets[0]!.isClosed).toBe(true);

    await vi.advanceTimersByTimeAsync(retryMs(1, () => 0.5));
    sockets[1]!.onopen!();
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS);
    expect(sockets[1]!.isClosed).toBe(true);
  });

  it("puts off the timeout from the server's acknowledgement, by the time it gives", async () => {
    subscribe();
    await settle();
    const socket = latest();
    socket.onopen!();
    await vi.advanceTimersByTimeAsync(1000);
    socket.say({ type: "connection_ack", connectionTimeoutMs: 2000 });
    await vi.advanceTimersByTimeAsync(1999);
    expect(socket.isClosed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(socket.isClosed).toBe(true);
  });

  it("waits AppSync's 5 minutes for a server that hasn't said its timeout", async () => {
    expect(DEFAULT_TIMEOUT_MS).toBe(300_000);
    subscribe();
    await settle();
    const socket = latest();
    socket.onopen!();
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS - 1);
    expect(socket.isClosed).toBe(false);
    socket.say({ type: "connection_ack" });
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS - 1);
    expect(socket.isClosed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(socket.isClosed).toBe(true);
  });

  it("doesn't let a dropped connection's timeout close the next one", async () => {
    subscribe();
    await settle();
    sockets[0]!.accept(5_000);
    await vi.advanceTimersByTimeAsync(1_000);
    sockets[0]!.close();
    await vi.advanceTimersByTimeAsync(retryMs(1, () => 0.5));
    sockets[1]!.accept(60_000);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sockets[1]!.isClosed).toBe(false);
  });

  it("uses the browser's WebSocket unless given one", async () => {
    const made: { url: string; protocols: string[] }[] = [];
    vi.stubGlobal(
      "WebSocket",
      class {
        constructor(url: string, protocols: string[]) {
          made.push({ url, protocols });
        }
      },
    );
    subscribe({ connect: undefined });
    await settle();
    expect(made).toEqual([{ url: `wss://${HOSTS.realtimeHost}/event/realtime`, protocols: expect.arrayContaining(["aws-appsync-event-ws"]) }]);
    vi.unstubAllGlobals();
  });

  it("closes and connects again when refused", async () => {
    for (const type of ["subscribe_error", "connection_error", "error"]) {
      sockets = [];
      const stop = subscribe();
      await settle();
      latest().onopen!();
      latest().say({ type, errors: [{ errorType: "UnauthorizedException" }] });
      expect(latest().isClosed, type).toBe(true);
      stop();
    }
    expect(console.error).toHaveBeenCalledWith("The live connection was refused", expect.objectContaining({ type: "error" }));
  });

  it("waits for a session, trying again as it would to connect", async () => {
    token = undefined;
    subscribe();
    await settle();
    expect(sockets).toEqual([]);
    expect(losses).toBe(1);

    token = "id-token";
    await vi.advanceTimersByTimeAsync(retryMs(1, () => 0.5));
    expect(sockets).toHaveLength(1);

    const failing = subscribe({ idToken: () => Promise.reject(new Error("no session")) });
    await settle();
    expect(console.error).toHaveBeenCalledWith("Couldn't read the session for live viewing", expect.any(Error));
    failing();
  });

  it("stops: closes the connection and connects no more, whatever was under way", async () => {
    const stop = subscribe();
    await settle();
    latest().accept(10_000);
    stop();
    expect(latest().isClosed).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(1);
    expect(losses).toBe(0);

    // Stopped while waiting to connect again, or for the token.
    const waiting = subscribe();
    await settle();
    latest().close();
    waiting();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(2);

    let release: (token: string) => void = () => {};
    const slow = subscribe({ idToken: () => new Promise<string>((resolve) => (release = resolve)) });
    slow();
    release("id-token");
    await settle();
    expect(sockets).toHaveLength(2);
  });

  it("ignores a socket it has already replaced", async () => {
    subscribe();
    await settle();
    const first = latest();
    first.accept();
    first.close();
    await vi.advanceTimersByTimeAsync(retryMs(1, () => 0.5));
    first.onclose!();
    expect(losses).toBe(1);
  });
});
