import { describe, expect, it } from 'vitest';
import { handler } from '../src/handler';
import { apiEvent } from './events';

/*
 * The handler, driven by payload 2.0 events. What every route does (the caller, errors, the request log line) is
 * shared's, tested in shared/test/api-handler.test.ts.
 */

describe('routing and auth', () => {
  it("returns 404 for an unknown route, and for match-engine's", async () => {
    expect((await handler(apiEvent('GET', '/leagues/'))).statusCode).toBe(404);
    expect((await handler(apiEvent('GET', '/user/me'))).statusCode).toBe(404);
  });

  it('returns 401 without an authorizer context or with an ID token', async () => {
    expect((await handler(apiEvent('GET', '/leagues', { subject: null }))).statusCode).toBe(401);
    expect((await handler(apiEvent('GET', '/leagues', { claims: { token_use: 'id' } }))).statusCode).toBe(401);
  });
});
