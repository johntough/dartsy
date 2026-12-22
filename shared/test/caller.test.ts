import { describe, expect, it } from 'vitest';
import { callerOf } from '../src/caller';
import { apiEvents } from '../testing/events';

const apiEvent = apiEvents(['GET /user/me']);

/** D4: what SecurityConfig's validator did, now that the HTTP API's authorizer checks signature, issuer and expiry. */

function statusOf(action: () => unknown): number | undefined {
  try {
    action();
    return undefined;
  } catch (error) {
    return (error as { statusCode?: number }).statusCode;
  }
}

describe('callerOf', () => {
  it("takes the subject from the authorizer's claims and the raw token from the header", () => {
    expect(callerOf(apiEvent('GET', '/user/me', { subject: 'user-a', token: 'abc.def.ghi' }))).toEqual({
      subject: 'user-a',
      accessToken: 'abc.def.ghi',
      groups: [],
    });
  });

  describe('groups, from the cognito:groups claim (tournament-live-viewing, D3)', () => {
    const groupsFrom = (claim: string | string[] | number) =>
      callerOf(apiEvent('GET', '/user/me', { claims: { 'cognito:groups': claim } })).groups;

    it('reads them as payload format 2.0 gives an array claim: one string, "[a b]"', () => {
      expect(groupsFrom('[dartsy-live-viewing]')).toEqual(['dartsy-live-viewing']);
      expect(groupsFrom('[admins dartsy-live-viewing]')).toEqual(['admins', 'dartsy-live-viewing']);
      expect(groupsFrom('[a  b ]')).toEqual(['a', 'b']);
      expect(groupsFrom('[]')).toEqual([]);
    });

    it('reads an array as it is, keeping only names', () => {
      expect(groupsFrom(['admins', 'dartsy-live-viewing'])).toEqual(['admins', 'dartsy-live-viewing']);
      expect(groupsFrom(['', 'admins'])).toEqual(['admins']);
    });

    it('fails closed to none for anything else', () => {
      expect(groupsFrom('dartsy-live-viewing')).toEqual([]);
      expect(groupsFrom('[dartsy-live-viewing')).toEqual([]);
      expect(groupsFrom('dartsy-live-viewing]')).toEqual([]);
      expect(groupsFrom('x[dartsy-live-viewing]')).toEqual([]);
      expect(groupsFrom('[dartsy-live-viewing]x')).toEqual([]);
      expect(groupsFrom(7)).toEqual([]);
    });
  });

  it('accepts a lower-case bearer scheme', () => {
    const event = apiEvent('GET', '/user/me');
    event.headers.authorization = 'bearer abc';
    expect(callerOf(event).accessToken).toBe('abc');
  });

  it('rejects an ID token, which the authorizer accepts because its aud is the app client ID', () => {
    expect(statusOf(() => callerOf(apiEvent('GET', '/user/me', { claims: { token_use: 'id', aud: 'test-client' } })))).toBe(401);
  });

  it('rejects a token with no token_use claim', () => {
    const event = apiEvent('GET', '/user/me');
    delete event.requestContext.authorizer.jwt.claims.token_use;
    expect(statusOf(() => callerOf(event))).toBe(401);
  });

  it('fails closed when there is no authorizer context (the route was deployed without the authorizer)', () => {
    expect(statusOf(() => callerOf(apiEvent('GET', '/user/me', { subject: null })))).toBe(401);
  });

  it('rejects claims with no subject', () => {
    expect(statusOf(() => callerOf(apiEvent('GET', '/user/me', { subject: '' })))).toBe(401);
  });

  it('rejects a request with no bearer token', () => {
    expect(statusOf(() => callerOf(apiEvent('GET', '/user/me', { token: null })))).toBe(401);
    const basic = apiEvent('GET', '/user/me');
    basic.headers.authorization = 'Basic dXNlcjpwYXNz';
    expect(statusOf(() => callerOf(basic))).toBe(401);
  });
});
