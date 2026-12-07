import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

/*
 * HTTP errors and responses (D10). Status codes are the Java service's; the error body is now { "message": "..." }.
 * The UI only reads status codes.
 */

export class HttpError extends Error {
  constructor(
    readonly statusCode: 400 | 401 | 403 | 404 | 409,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'HttpError';
  }
}

/** Unacceptable content from an allowed caller. */
export const badRequest = (message: string, options?: ErrorOptions) => new HttpError(400, message, options);

/** No caller, or not one this API accepts. */
export const unauthorized = (message: string) => new HttpError(401, message);

/** A caller who may not do this to this resource. */
export const forbidden = (message: string) => new HttpError(403, message);

/** An unknown match, user or route. */
export const notFound = (message: string) => new HttpError(404, message);

/** A change that would undo newer state, such as a stale tab saving an older match over a newer one. */
export const conflict = (message: string) => new HttpError(409, message);

export type HttpResponse = APIGatewayProxyStructuredResultV2;

export function json(statusCode: number, body: unknown): HttpResponse {
  return {
    statusCode,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

/** A plain-text body, such as the bare matchId that POST /match/local/configure returns. */
export function text(statusCode: number, body: string): HttpResponse {
  return {
    statusCode,
    headers: { 'content-type': 'text/plain;charset=UTF-8' },
    body,
  };
}

export function empty(statusCode: number): HttpResponse {
  return { statusCode };
}

export function errorResponse(statusCode: number, message: string): HttpResponse {
  return json(statusCode, { message });
}
