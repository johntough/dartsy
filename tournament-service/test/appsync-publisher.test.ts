import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppSyncLivePublisher, NodeSha256, PUBLISH_TIMEOUT_MS, livePublisherOf } from '../src/appsync-publisher';
import { type LiveEvent, NO_LIVE_PUBLISHER } from '../src/board-live';

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const digestOf = async (sha: NodeSha256, ...chunks: string[]) => {
  for (const chunk of chunks) sha.update(new TextEncoder().encode(chunk));
  return hex(await sha.digest());
};

describe('NodeSha256', () => {
  it('is SHA-256, over every chunk it is given, and starts again when reset (FIPS 180-2 vectors)', async () => {
    const abc = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    expect(await digestOf(new NodeSha256(), 'abc')).toBe(abc);
    expect(await digestOf(new NodeSha256(), 'a', 'b', 'c')).toBe(abc);
    expect(await digestOf(new NodeSha256(), '')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');

    const sha = new NodeSha256();
    await digestOf(sha, 'something else');
    sha.reset();
    expect(await digestOf(sha, 'abc')).toBe(abc);
  });

  it('is HMAC-SHA-256 with a secret, given as a string, bytes or a buffer, and keeps it when reset (RFC 4231 case 2)', async () => {
    const mac = '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843';
    const key = new TextEncoder().encode('Jefe');
    for (const secret of ['Jefe', key, key.buffer, new Uint8Array([0, ...key]).subarray(1)]) {
      expect(await digestOf(new NodeSha256(secret), 'what do ya want ', 'for nothing?'), String(secret)).toBe(mac);
    }
    const hmac = new NodeSha256('Jefe');
    await digestOf(hmac, 'something else');
    hmac.reset();
    expect(await digestOf(hmac, 'what do ya want for nothing?')).toBe(mac);
  });
});

describe('AppSyncLivePublisher (tournament-live-viewing, D9)', () => {
  const HOST = 'abc123.appsync-api.eu-west-2.amazonaws.com';
  const EVENT: LiveEvent = { type: 'stopped', attempt: 3 };
  const credentials = async () => ({ accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret', sessionToken: 'session' });
  const answer = (status: number, body: unknown) => vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
  const publisher = (fetch: typeof globalThis.fetch) => new AppSyncLivePublisher({ httpDns: HOST, region: 'eu-west-2', credentials, fetch });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("posts the event to the match's channel, signed for AppSync with the function's credentials", async () => {
    vi.useFakeTimers({ now: new Date('2026-12-22T10:20:30Z'), toFake: ['Date'] });
    const fetch = answer(200, { failed: [], successful: [{ identifier: 'x', index: 0 }] });

    await publisher(fetch).publish('t-1', 4, EVENT);

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`https://${HOST}/event`);
    expect(init!.method).toBe('POST');
    expect(JSON.parse(init!.body as string)).toEqual({ channel: '/live/t-1/4', events: ['{"type":"stopped","attempt":3}'] });
    const headers = init!.headers as Record<string, string>;
    expect(headers).toMatchObject({
      host: HOST,
      'content-type': 'application/json',
      'x-amz-date': '20261222T102030Z',
      'x-amz-security-token': 'session',
    });
    expect(headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20261222\/eu-west-2\/appsync\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date;x-amz-security-token, Signature=[0-9a-f]{64}$/,
    );
    // Signed over the body it sends.
    expect(headers['x-amz-content-sha256']).toBe(await digestOf(new NodeSha256(), init!.body as string));
  });

  it('gives up after a second', async () => {
    expect(PUBLISH_TIMEOUT_MS).toBe(1000);
    const never = vi.fn<typeof fetch>(
      (_, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))),
    );
    const started = Date.now();

    await expect(publisher(never).publish('t-1', 4, EVENT)).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(Date.now() - started).toBeGreaterThanOrEqual(PUBLISH_TIMEOUT_MS - 50);
  });

  it('fails when the API refuses it, or any event in it', async () => {
    await expect(publisher(answer(403, { errors: ['no'] })).publish('t-1', 4, EVENT)).rejects.toThrow(
      'The Event API answered 403: {"errors":["no"]}',
    );
    await expect(publisher(answer(200, { failed: [{ index: 0, code: 400 }] })).publish('t-1', 4, EVENT)).rejects.toThrow(
      'The Event API refused the event: [{"index":0,"code":400}]',
    );
    await expect(publisher(answer(200, {})).publish('t-1', 4, EVENT)).resolves.toBeUndefined();
  });

  it('is used only where there is an Event API (D14)', async () => {
    expect(livePublisherOf({ liveEventsHttpDns: null, region: 'eu-west-2' }, credentials)).toBe(NO_LIVE_PUBLISHER);

    const fetch = answer(200, { failed: [] });
    vi.stubGlobal('fetch', fetch);
    const publisher = livePublisherOf({ liveEventsHttpDns: HOST, region: 'eu-west-1' }, credentials);
    expect(publisher).toBeInstanceOf(AppSyncLivePublisher);
    await publisher.publish('t-1', 2, EVENT);
    expect(fetch.mock.calls[0]![0]).toBe(`https://${HOST}/event`);
    expect((fetch.mock.calls[0]![1]!.headers as Record<string, string>).authorization).toContain('/eu-west-1/appsync/aws4_request');
  });

  it("uses the runtime's fetch unless given one", async () => {
    const fetch = answer(200, { failed: [] });
    vi.stubGlobal('fetch', fetch);
    await new AppSyncLivePublisher({ httpDns: HOST, region: 'eu-west-2', credentials }).publish('t-1', 0, EVENT);
    expect(fetch).toHaveBeenCalledOnce();
  });
});
