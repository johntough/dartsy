import { authFetch, MATCH_ENGINE_URL, openFetch } from "@/lib/auth";

/*
 * Requests to the HTTP API that every service shares. A failed one throws an ApiRequestError, whose status tells a
 * screen what happened: deleted (404), changed elsewhere first (409), or the service being down.
 */

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

/** Whether a request failed with this HTTP status. */
export const hasStatus = (error: unknown, status: number) => error instanceof ApiRequestError && error.status === status;

/** Sends a request as the signed-in player. `what` completes "Couldn't …" in the error, for the log. */
export async function send(path: string, init: RequestInit, what: string): Promise<Response> {
  return checked(await authFetch(`${MATCH_ENGINE_URL}${path}`, init), what);
}

/** Reads something public, under /public, without signing in. */
export async function readOpenly(path: string, what: string): Promise<Response> {
  return checked(await openFetch(`${MATCH_ENGINE_URL}/public${path}`), what);
}

function checked(response: Response, what: string): Response {
  if (!response.ok) throw new ApiRequestError(`Couldn't ${what}: HTTP ${response.status}`, response.status);
  return response;
}

export const asJson = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
