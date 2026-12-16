import { describe, expect, it } from 'vitest';
import { ROUTE_KEYS, matchRoute } from '../src/routes';

describe('matchRoute', () => {
  it('matches each route key by method and path', () => {
    expect(matchRoute('GET', '/user/me')).toEqual({ routeKey: 'GET /user/me', params: {} });
    expect(matchRoute('PUT', '/user/me')).toEqual({ routeKey: 'PUT /user/me', params: {} });
    expect(matchRoute('PUT', '/user/me/profile')?.routeKey).toBe('PUT /user/me/profile');
  });

  it('names path parameters, leaving them URL-encoded', () => {
    expect(matchRoute('PUT', '/match/local/m%201/updateState')).toEqual({
      routeKey: 'PUT /match/local/{matchId}/updateState',
      params: { matchId: 'm%201' },
    });
    expect(matchRoute('GET', '/match/restore/abc')).toEqual({
      routeKey: 'GET /match/restore/{matchId}',
      params: { matchId: 'abc' },
    });
  });

  it('matches nothing for another method, a longer or shorter path, an empty segment, or the root', () => {
    expect(matchRoute('POST', '/user/me')).toBeUndefined();
    expect(matchRoute('OPTIONS', '/user/me')).toBeUndefined();
    expect(matchRoute('GET', '/user/me/')).toBeUndefined();
    expect(matchRoute('GET', '/user')).toBeUndefined();
    expect(matchRoute('PUT', '/match/local//updateState')).toBeUndefined();
    expect(matchRoute('GET', '/match/restore/a/b')).toBeUndefined();
    expect(matchRoute('GET', '/')).toBeUndefined();
  });

  it('has no duplicate route keys, and none that API Gateway would treat as a catch-all', () => {
    expect(new Set(ROUTE_KEYS).size).toBe(ROUTE_KEYS.length);
    for (const key of ROUTE_KEYS) {
      expect(key).toMatch(/^(GET|POST|PUT|DELETE) \/[\w/{}]+$/);
      expect(key).not.toContain('+}');
    }
  });
});
