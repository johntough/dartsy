import { describe, expect, it } from 'vitest';
import { routeMatcher } from '../src/routes';

const matchRoute = routeMatcher([
  'GET /user/me',
  'PUT /user/me',
  'PUT /match/local/{matchId}/updateState',
  'PUT /tournaments/{tournamentId}/matches/{matchIndex}',
]);

describe('routeMatcher', () => {
  it('matches each route key by method and path', () => {
    expect(matchRoute('GET', '/user/me')).toEqual({ routeKey: 'GET /user/me', params: {} });
    expect(matchRoute('PUT', '/user/me')).toEqual({ routeKey: 'PUT /user/me', params: {} });
  });

  it('names path parameters, leaving them URL-encoded', () => {
    expect(matchRoute('PUT', '/match/local/m%201/updateState')).toEqual({
      routeKey: 'PUT /match/local/{matchId}/updateState',
      params: { matchId: 'm%201' },
    });
    expect(matchRoute('PUT', '/tournaments/t1/matches/3')?.params).toEqual({ tournamentId: 't1', matchIndex: '3' });
  });

  it('matches nothing for another method, a longer or shorter path, an empty segment, or the root', () => {
    expect(matchRoute('POST', '/user/me')).toBeUndefined();
    expect(matchRoute('OPTIONS', '/user/me')).toBeUndefined();
    expect(matchRoute('GET', '/user/me/')).toBeUndefined();
    expect(matchRoute('GET', '/user')).toBeUndefined();
    expect(matchRoute('PUT', '/match/local//updateState')).toBeUndefined();
    expect(matchRoute('PUT', '/match/local/a/b/updateState')).toBeUndefined();
    expect(matchRoute('GET', '/')).toBeUndefined();
  });
});
