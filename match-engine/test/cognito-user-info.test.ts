import { describe, expect, it } from 'vitest';
import { CognitoUserInfoClient, userInfoUrl } from '../src/cognito-user-info';

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { fn, calls };
}

describe('CognitoUserInfoClient', () => {
  it("calls the pool's userInfo endpoint with the caller's token and reads email and name", async () => {
    const { fn, calls } = fakeFetch(200, { sub: 'user-a', email: 'alice@example.com', name: 'Alice', email_verified: 'true' });

    const info = await new CognitoUserInfoClient(userInfoUrl('auth.example.test'), fn).fetch('token-a');

    expect(info).toEqual({ email: 'alice@example.com', name: 'Alice' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://auth.example.test/oauth2/userInfo');
    expect(new Headers(calls[0]!.init?.headers).get('authorization')).toBe('Bearer token-a');
  });

  it('reads missing fields as null', async () => {
    const { fn } = fakeFetch(200, { sub: 'user-a' });

    expect(await new CognitoUserInfoClient('https://x/oauth2/userInfo', fn).fetch('t')).toEqual({ email: null, name: null });
  });

  it('throws when the body is not an object', async () => {
    const { fn } = fakeFetch(200, 'just a string');

    await expect(new CognitoUserInfoClient('https://x/oauth2/userInfo', fn).fetch('t')).rejects.toThrow('no object');
  });

  it('throws on an error status', async () => {
    const { fn } = fakeFetch(401, { error: 'invalid_token' });

    await expect(new CognitoUserInfoClient('https://x/oauth2/userInfo', fn).fetch('t')).rejects.toThrow('HTTP 401');
  });
});
