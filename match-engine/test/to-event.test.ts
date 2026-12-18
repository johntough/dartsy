import { routeMatcher } from '@dartsy/shared/routes';
import { describe, expect, it } from 'vitest';
import {
  type CorsSettings,
  type IncomingRequest,
  fromInvokeResult,
  isPreflight,
  preflightResponse,
  toEvent,
  withCors,
} from '../local/to-event';
import { ROUTE_KEYS } from '../src/routes';

const matchRoute = routeMatcher(ROUTE_KEYS);

const NOW = new Date('2026-12-05T12:34:56Z');
const UPDATE_STATE = matchRoute('PUT', '/match/local/m%201/updateState')!;
const GET_ME = matchRoute('GET', '/user/me')!;
const AUTH = { claims: { sub: 'alice', token_use: 'access' }, scopes: ['openid'] };
const CORS: CorsSettings = {
  allowedOrigin: 'http://localhost:3000',
  allowedMethods: ['GET', 'POST', 'PUT'],
  allowedHeaders: ['authorization', 'content-type'],
};

function request(change: Partial<IncomingRequest> = {}): IncomingRequest {
  return {
    method: 'PUT',
    url: '/match/local/m%201/updateState',
    headers: { host: 'localhost:8080', authorization: 'Bearer t', 'content-type': 'application/json', 'user-agent': 'ua' },
    body: Buffer.from('{"matchId":"m 1"}'),
    sourceIp: '172.18.0.1',
    ...change,
  };
}

describe('toEvent', () => {
  it('builds a payload 2.0 event with the authorizer context', () => {
    const event = toEvent(request(), AUTH, 'req-1', NOW, UPDATE_STATE);

    expect(event).toMatchObject({
      version: '2.0',
      routeKey: 'PUT /match/local/{matchId}/updateState',
      rawPath: '/match/local/m%201/updateState',
      rawQueryString: '',
      headers: { authorization: 'Bearer t', 'content-type': 'application/json', host: 'localhost:8080' },
      body: '{"matchId":"m 1"}',
      isBase64Encoded: false,
      pathParameters: { matchId: 'm 1' },
      requestContext: {
        http: { method: 'PUT', path: '/match/local/m 1/updateState', sourceIp: '172.18.0.1', userAgent: 'ua' },
        authorizer: { jwt: { claims: { sub: 'alice', token_use: 'access' }, scopes: ['openid'] } },
        requestId: 'req-1',
        routeKey: 'PUT /match/local/{matchId}/updateState',
        stage: '$default',
        time: '05/Dec/2026:12:34:56 +0000',
        timeEpoch: NOW.getTime(),
      },
    });
    expect(event).not.toHaveProperty('queryStringParameters');
    expect(event).not.toHaveProperty('cookies');
  });

  it('has no authorizer context for a route without one, and passes on the header as sent', () => {
    const headers = { authorization: 'Board secret' };
    const event = toEvent(request({ url: '/user/me', headers }), undefined, 'req-1', NOW, GET_ME);

    expect(event.requestContext).not.toHaveProperty('authorizer');
    expect(event.headers).toEqual(headers);
  });

  it('splits the query string, joins repeated headers and moves cookies to their own list', () => {
    const event = toEvent(
      request({ url: '/user/me?a=1&b=2&a=3', headers: { accept: ['a', 'b'], cookie: 'x=1; y=2' } }),
      AUTH,
      'req-1',
      NOW,
      GET_ME,
    );

    expect(event.rawPath).toBe('/user/me');
    expect(event.routeKey).toBe('GET /user/me');
    expect(event).not.toHaveProperty('pathParameters');
    expect(event.rawQueryString).toBe('a=1&b=2&a=3');
    expect(event.queryStringParameters).toEqual({ a: '1,3', b: '2' });
    expect(event.headers).toEqual({ accept: 'a,b' });
    expect(event.cookies).toEqual(['x=1', 'y=2']);
  });

  it('sends no body field for an empty body, and base64 for a body that is not UTF-8', () => {
    const empty = toEvent(request({ method: 'GET', body: Buffer.alloc(0) }), AUTH, 'r', NOW, UPDATE_STATE);
    expect(empty).not.toHaveProperty('body');
    expect(empty.isBase64Encoded).toBe(false);

    const binary = toEvent(request({ body: Buffer.from([0xff, 0xfe, 0x00]) }), AUTH, 'r', NOW, UPDATE_STATE);
    expect(binary.isBase64Encoded).toBe(true);
    expect(binary.body).toBe('//4A');
  });
});

describe('fromInvokeResult', () => {
  it("maps the function's structured response", () => {
    const outcome = fromInvokeResult(
      200,
      JSON.stringify({ statusCode: 201, headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: 'm1', cookies: ['a=1'] }),
    );

    expect(outcome).toEqual({
      kind: 'response',
      response: { statusCode: 201, headers: { 'content-type': 'text/plain;charset=UTF-8' }, cookies: ['a=1'], body: Buffer.from('m1') },
    });
  });

  it('maps a response with no body, and decodes a base64 body', () => {
    expect(fromInvokeResult(200, '{"statusCode":204}')).toMatchObject({ response: { statusCode: 204, body: Buffer.alloc(0) } });
    expect(fromInvokeResult(200, '{"statusCode":200,"body":"aGk=","isBase64Encoded":true}')).toMatchObject({
      response: { body: Buffer.from('hi') },
    });
  });

  it('treats any other JSON as a 200 JSON body, as API Gateway does', () => {
    expect(fromInvokeResult(200, '{"hello":"world"}')).toMatchObject({
      response: { statusCode: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from('{"hello":"world"}') },
    });
  });

  it.each([
    ['a thrown error', 200, '{"errorType":"Error","errorMessage":"boom"}'],
    ['a timeout', 200, '{"errorType":"Sandbox.Timedout","errorMessage":"Task timed out after 10.00 seconds"}'],
    ['a non-JSON body', 200, 'not json'],
    ['an RIE error status', 502, ''],
  ])('reports %s as a function error', (_, status, body) => {
    expect(fromInvokeResult(status, body).kind).toBe('function-error');
  });
});

describe('CORS', () => {
  const preflightHeaders = { origin: 'http://localhost:3000', 'access-control-request-method': 'PUT' };

  it('recognises a preflight by OPTIONS with Access-Control-Request-Method', () => {
    expect(isPreflight('OPTIONS', preflightHeaders)).toBe(true);
    expect(isPreflight('OPTIONS', { origin: 'http://localhost:3000' })).toBe(false);
    expect(isPreflight('PUT', preflightHeaders)).toBe(false);
  });

  it('answers a preflight from the allowed origin, without credentials', () => {
    const response = preflightResponse(preflightHeaders, CORS);

    expect(response.statusCode).toBe(204);
    expect(response.headers).toEqual({
      'access-control-allow-origin': 'http://localhost:3000',
      'access-control-allow-methods': 'GET,POST,PUT',
      'access-control-allow-headers': 'authorization,content-type',
    });
  });

  it('gives a preflight from another origin no CORS headers', () => {
    expect(preflightResponse({ ...preflightHeaders, origin: 'https://evil.example' }, CORS).headers).toEqual({});
  });

  it('adds allow-origin to responses for the allowed origin only', () => {
    const base = { statusCode: 200, headers: { 'content-type': 'application/json' }, cookies: [], body: Buffer.alloc(0) };

    expect(withCors(base, { origin: 'http://localhost:3000' }, CORS).headers['access-control-allow-origin']).toBe(
      'http://localhost:3000',
    );
    expect(withCors(base, { origin: 'https://evil.example' }, CORS).headers).not.toHaveProperty('access-control-allow-origin');
    expect(withCors(base, {}, CORS).headers).not.toHaveProperty('access-control-allow-origin');
  });
});
