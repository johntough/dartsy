import { type JWTPayload, type JWTVerifyGetKey, SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { type AuthorizerSettings, authorize, issuerFor, tokenFrom } from '../local/jwt-authorizer';

/** The local gateway's emulation of the HTTP API JWT authorizer, against a local key pair instead of Cognito. */

const ISSUER = issuerFor('eu-west-2', 'eu-west-2_test');
const SETTINGS: AuthorizerSettings = { issuer: ISSUER, audience: ['test-client'] };
const NOW = new Date('2026-12-05T12:00:00Z');
const NOW_S = NOW.getTime() / 1000;

let keys: JWTVerifyGetKey;
let privateKey: CryptoKey;
let otherPrivateKey: CryptoKey;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  const other = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  otherPrivateKey = other.privateKey;
  keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'key-1', alg: 'RS256', use: 'sig' }] });
});

/** A Cognito-shaped access token: no aud, client_id instead. */
function accessClaims(change: JWTPayload = {}): JWTPayload {
  return {
    sub: 'user-a',
    iss: ISSUER,
    client_id: 'test-client',
    token_use: 'access',
    scope: 'openid email',
    iat: NOW_S - 60,
    exp: NOW_S + 900,
    ...change,
  };
}

async function sign(claims: JWTPayload, key: CryptoKey = privateKey, kid = 'key-1'): Promise<string> {
  return new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid }).sign(key);
}

async function check(claims: JWTPayload, options: { key?: CryptoKey; kid?: string; header?: (t: string) => string } = {}) {
  const token = await sign(claims, options.key, options.kid);
  return authorize((options.header ?? ((t) => `Bearer ${t}`))(token), keys, SETTINGS, NOW);
}

describe('authorize', () => {
  it('accepts a valid access token and passes its claims as strings, with its scopes', async () => {
    const result = await check(accessClaims({ 'cognito:groups': ['admins', 'players'] }));

    expect(result).toEqual({
      ok: true,
      claims: {
        sub: 'user-a',
        iss: ISSUER,
        client_id: 'test-client',
        token_use: 'access',
        scope: 'openid email',
        iat: String(NOW_S - 60),
        exp: String(NOW_S + 900),
        'cognito:groups': '[admins players]',
      },
      scopes: ['openid', 'email'],
    });
  });

  it('accepts a token without the Bearer prefix, as API Gateway does', async () => {
    expect((await check(accessClaims(), { header: (t) => t })).ok).toBe(true);
  });

  it('accepts an ID token (aud = the app client), like the real authorizer: the function rejects it', async () => {
    const result = await check({ sub: 'user-a', iss: ISSUER, aud: 'test-client', token_use: 'id', iat: NOW_S, exp: NOW_S + 900 });

    expect(result).toMatchObject({ ok: true, claims: { token_use: 'id' } });
  });

  it.each<[string, JWTPayload]>([
    ['another issuer', accessClaims({ iss: 'https://cognito-idp.eu-west-2.amazonaws.com/other' })],
    ['an expired token', accessClaims({ exp: NOW_S - 1 })],
    ['a token expiring now', accessClaims({ exp: NOW_S })],
    ['no exp', accessClaims({ exp: undefined })],
    ['nbf in the future', accessClaims({ nbf: NOW_S + 60 })],
    ['iat in the future', accessClaims({ iat: NOW_S + 60 })],
    ['another client', accessClaims({ client_id: 'other-client' })],
    ['neither aud nor client_id', accessClaims({ client_id: undefined })],
    ['an aud that does not match, even with a matching client_id', accessClaims({ aud: 'other-client' })],
  ])('rejects %s', async (_, claims) => {
    expect((await check(claims)).ok).toBe(false);
  });

  it('accepts an aud list containing the client', async () => {
    expect((await check(accessClaims({ aud: ['x', 'test-client'], client_id: undefined }))).ok).toBe(true);
  });

  it('rejects a token signed by another key, or naming an unknown key', async () => {
    expect((await check(accessClaims(), { key: otherPrivateKey })).ok).toBe(false);
    expect((await check(accessClaims(), { kid: 'key-2' })).ok).toBe(false);
  });

  it('rejects a non-RSA token', async () => {
    const hs = await new SignJWT(accessClaims()).setProtectedHeader({ alg: 'HS256', kid: 'key-1' }).sign(new Uint8Array(32));

    expect((await authorize(`Bearer ${hs}`, keys, SETTINGS, NOW)).ok).toBe(false);
  });

  it('rejects a missing, empty or malformed token', async () => {
    expect((await authorize(undefined, keys, SETTINGS, NOW)).ok).toBe(false);
    expect((await authorize('Bearer ', keys, SETTINGS, NOW)).ok).toBe(false);
    expect((await authorize('Bearer not-a-jwt', keys, SETTINGS, NOW)).ok).toBe(false);
  });
});

describe('tokenFrom', () => {
  it('strips an optional, case-insensitive Bearer prefix', () => {
    expect(tokenFrom('Bearer abc')).toBe('abc');
    expect(tokenFrom('bearer  abc ')).toBe('abc');
    expect(tokenFrom('abc')).toBe('abc');
    expect(tokenFrom('  ')).toBeUndefined();
    expect(tokenFrom(undefined)).toBeUndefined();
  });
});
