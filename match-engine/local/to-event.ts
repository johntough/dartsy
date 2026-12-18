/*
 * HTTP request -> payload format 2.0 event, and the function's result -> HTTP response, as an API Gateway HTTP API
 * with a Lambda proxy integration does it (D6). Kept free of I/O so it can be unit-tested. Never part of the Lambda
 * image.
 */
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import type { RouteMatch } from '@dartsy/shared/routes';
import type { EventClaims } from './jwt-authorizer';

export interface IncomingRequest {
  method: string;
  /** The request target: path and query string, still URL-encoded. */
  url: string;
  /** Node's IncomingMessage.headers: names already lower-cased. */
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
  sourceIp: string;
}

export interface Authorization {
  claims: EventClaims;
  scopes: string[];
}

export interface OutgoingResponse {
  statusCode: number;
  headers: Record<string, string>;
  /** Set-Cookie values, one header each. */
  cookies: string[];
  body: Buffer;
}

export function toEvent(
  request: IncomingRequest,
  /** Undefined for a route without the authorizer: the event then has no authorizer context at all. */
  authorization: Authorization | undefined,
  requestId: string,
  now: Date,
  route: RouteMatch,
): APIGatewayProxyEventV2WithJWTAuthorizer {
  const { rawPath, rawQueryString } = splitUrl(request.url);
  const pathParameters = Object.entries(route.params).map(([name, value]) => [name, safeDecode(value)]);

  // Payload 2.0: header names lower-cased, repeated headers joined with commas, cookies in their own list.
  const headers: Record<string, string> = {};
  let cookies: string[] | undefined;
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined) {
      continue;
    }
    if (name === 'cookie') {
      cookies = (Array.isArray(value) ? value.join('; ') : value).split(/;\s*/).filter(Boolean);
      continue;
    }
    headers[name] = Array.isArray(value) ? value.join(',') : value;
  }

  const queryStringParameters = parseQuery(rawQueryString);
  const body = encodeBody(request.body);

  const event = {
    version: '2.0',
    routeKey: route.routeKey,
    rawPath,
    rawQueryString,
    ...(cookies !== undefined && { cookies }),
    headers,
    ...(queryStringParameters !== undefined && { queryStringParameters }),
    requestContext: {
      accountId: '000000000000',
      apiId: 'local',
      ...(authorization !== undefined && {
        authorizer: { principalId: '', integrationLatency: 0, jwt: { claims: authorization.claims, scopes: authorization.scopes } },
      }),
      domainName: headers.host ?? 'localhost',
      domainPrefix: (headers.host ?? 'localhost').split('.')[0]!,
      http: {
        method: request.method,
        path: safeDecode(rawPath),
        protocol: 'HTTP/1.1',
        sourceIp: request.sourceIp,
        userAgent: headers['user-agent'] ?? '',
      },
      requestId,
      routeKey: route.routeKey,
      stage: '$default',
      time: formatTime(now),
      timeEpoch: now.getTime(),
    },
    // Only routes with {name} segments have pathParameters at all.
    ...(pathParameters.length > 0 && { pathParameters: Object.fromEntries(pathParameters) }),
    ...(body !== undefined && body),
  };
  return event as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

/** The request target split as API Gateway does: rawPath and rawQueryString, both still URL-encoded. */
export function splitUrl(url: string): { rawPath: string; rawQueryString: string } {
  const queryStart = url.indexOf('?');
  return queryStart === -1
    ? { rawPath: url, rawQueryString: '' }
    : { rawPath: url.slice(0, queryStart), rawQueryString: url.slice(queryStart + 1) };
}

/** UTF-8 text is passed as-is; anything else base64-encoded. No body at all: no body field. */
function encodeBody(body: Buffer): { body: string; isBase64Encoded: boolean } | { isBase64Encoded: false } {
  if (body.length === 0) {
    return { isBase64Encoded: false };
  }
  try {
    return { body: new TextDecoder('utf-8', { fatal: true }).decode(body), isBase64Encoded: false };
  } catch {
    return { body: body.toString('base64'), isBase64Encoded: true };
  }
}

function parseQuery(rawQueryString: string): Record<string, string> | undefined {
  if (rawQueryString === '') {
    return undefined;
  }
  const parameters: Record<string, string> = {};
  for (const [name, value] of new URLSearchParams(rawQueryString)) {
    parameters[name] = name in parameters ? `${parameters[name]},${value}` : value;
  }
  return parameters;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** API Gateway's requestContext.time format, e.g. 05/Dec/2026:12:00:00 +0000. */
function formatTime(now: Date): string {
  const month = now.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(now.getUTCDate())}/${month}/${now.getUTCFullYear()}:${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())} +0000`;
}

/** What API Gateway answers when the function fails (an error, a timeout, or a response it can't use). */
export function internalServerError(): OutgoingResponse {
  return jsonResponse(500, { message: 'Internal Server Error' });
}

export function jsonResponse(statusCode: number, body: unknown, headers: Record<string, string> = {}): OutgoingResponse {
  return {
    statusCode,
    headers: { 'content-type': 'application/json', ...headers },
    cookies: [],
    body: Buffer.from(JSON.stringify(body)),
  };
}

export type InvokeOutcome = { kind: 'response'; response: OutgoingResponse } | { kind: 'function-error'; reason: string };

/**
 * The RIE's answer -> the HTTP response, by API Gateway's payload 2.0 rules:
 * - an object with statusCode is the response: its headers, cookies and body (base64-decoded if isBase64Encoded);
 * - anything else that's valid JSON is a 200 with that JSON as an application/json body;
 * - an errorType in the body (a thrown error or a timeout, as the RIE reports them), a non-2xx from the RIE, or a body
 *   that isn't JSON is a function error: 500.
 */
export function fromInvokeResult(status: number, rawBody: string): InvokeOutcome {
  if (status < 200 || status > 299) {
    return { kind: 'function-error', reason: `RIE returned HTTP ${status}: ${rawBody.slice(0, 500)}` };
  }

  let result: unknown;
  try {
    result = JSON.parse(rawBody);
  } catch {
    return { kind: 'function-error', reason: 'the function did not return JSON' };
  }

  if (isObject(result) && typeof result.errorType === 'string') {
    return { kind: 'function-error', reason: `${result.errorType}: ${String(result.errorMessage ?? '')}` };
  }

  if (!isObject(result) || typeof result.statusCode !== 'number') {
    return { kind: 'response', response: jsonResponse(200, result) };
  }

  const headers: Record<string, string> = {};
  if (isObject(result.headers)) {
    for (const [name, value] of Object.entries(result.headers)) {
      headers[name.toLowerCase()] = String(value);
    }
  }
  const body = typeof result.body === 'string' ? result.body : '';
  return {
    kind: 'response',
    response: {
      statusCode: result.statusCode,
      headers,
      cookies: Array.isArray(result.cookies) ? result.cookies.map(String) : [],
      body: result.isBase64Encoded === true ? Buffer.from(body, 'base64') : Buffer.from(body, 'utf8'),
    },
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/*
 * CORS, as the HTTP API's CORS configuration answers it (it replaces the Java WebConfig): one allowed origin, methods
 * GET, POST and PUT, headers Authorization and Content-Type, no credentials. With CORS configured and no route matching
 * OPTIONS, API Gateway answers preflights itself, before the authorizer, and adds the allow-origin header to every
 * response for an allowed origin.
 */

export interface CorsSettings {
  allowedOrigin: string;
  allowedMethods: readonly string[];
  allowedHeaders: readonly string[];
}

export function isPreflight(method: string, headers: IncomingRequest['headers']): boolean {
  return method === 'OPTIONS' && headers['access-control-request-method'] !== undefined;
}

/** 204, with the CORS headers only if the origin is allowed: a browser blocks the request without them. */
export function preflightResponse(headers: IncomingRequest['headers'], cors: CorsSettings): OutgoingResponse {
  const allowed = headers.origin === cors.allowedOrigin;
  return {
    statusCode: 204,
    headers: allowed
      ? {
          'access-control-allow-origin': cors.allowedOrigin,
          'access-control-allow-methods': cors.allowedMethods.join(','),
          'access-control-allow-headers': cors.allowedHeaders.join(','),
        }
      : {},
    cookies: [],
    body: Buffer.alloc(0),
  };
}

/** Adds allow-origin to an actual (non-preflight) response, if the request came from the allowed origin. */
export function withCors(response: OutgoingResponse, headers: IncomingRequest['headers'], cors: CorsSettings): OutgoingResponse {
  if (headers.origin !== cors.allowedOrigin) {
    return response;
  }
  return { ...response, headers: { ...response.headers, 'access-control-allow-origin': cors.allowedOrigin } };
}
