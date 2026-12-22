import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * The live namespace's subscribe handler (spec: tournament-live-viewing, D11). There's no APPSYNC_JS emulator: it's run
 * here in Node with util as the global AppSync gives it, and its source is checked for what that runtime lacks.
 */

const SOURCE = readFileSync(new URL('../lib/live-channel/handler.js', import.meta.url), 'utf8');
const ID = '3f2b8c1e-9a4d-4e7f-b6c5-0d1e2f3a4b5c';
const unauthorized = vi.fn();

beforeEach(() => {
  vi.stubGlobal('util', { unauthorized });
});

afterEach(() => {
  vi.unstubAllGlobals();
  unauthorized.mockReset();
});

const subscribe = async (path: string) => {
  const { onSubscribe } = await import('../lib/live-channel/handler.js');
  onSubscribe({ info: { channel: { path, segments: path.split('/').slice(1) } } });
  return unauthorized.mock.calls.length === 0;
};

describe('the live channel subscribe handler', () => {
  it("lets a signed-in user subscribe to one match's channel", async () => {
    for (const path of [`/live/${ID}/0`, `/live/${ID}/7`, `/live/${ID}/10`, `/live/${ID}/9999`, `/live/${ID.toUpperCase()}/3`]) {
      unauthorized.mockReset();
      expect(await subscribe(path), path).toBe(true);
    }
  });

  it('refuses a wildcard, or any channel that is not exactly one match', async () => {
    for (const path of [
      '/live/*',
      `/live/${ID}/*`,
      `/live/${ID}`,
      `/live/${ID}/3/x`,
      `/other/${ID}/3`,
      '/live/not-a-uuid/3',
      `/live/${ID.replace('3f2b8c1e', '3f2b8c1')}/3`,
      `/live/${ID.replace('3f2b8c1e', '3f2b8c1g')}/3`,
      `/live/${ID.replaceAll('-', '')}/3`,
      `/live/${ID}-0000/3`,
      `/live/${ID}/`,
      `/live/${ID}/03`,
      `/live/${ID}/10000`,
      `/live/${ID}/-1`,
      `/live/${ID}/1.5`,
      `/live/${ID}/1e3`,
    ]) {
      unauthorized.mockReset();
      expect(await subscribe(path), path).toBe(false);
    }
  });

  it('uses only what the APPSYNC_JS runtime supports', () => {
    const code = SOURCE.replaceAll(/\/\/.*$|\/\*\*.*\*\//gm, '');
    for (const unsupported of [/\bthrow\b/, /\btry\b/, /\bwhile\b/, /\bcontinue\b/, /\bfor\s*\(/, /\+\+|--/, /\sin\s/, /\bRegExp\b/, /[(=,]\s*\/[^/*]/, /\bimport\b/, /\bincludes\(/]) {
      expect(code, String(unsupported)).not.toMatch(unsupported);
    }
    expect(code).toMatch(/^export function onSubscribe\(ctx\)/m);
  });
});
