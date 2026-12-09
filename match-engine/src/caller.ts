import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import { unauthorized } from './http';

/** The signed-in user making the request. */
export interface Caller {
  /** The Cognito sub: the only source of the caller's identity. No endpoint takes a user ID. */
  subject: string;
  /** The raw access token, for calling Cognito's userInfo endpoint as the caller. */
  accessToken: string;
}

const BEARER = /^Bearer\s+(\S+)$/i;

/**
 * The caller, from the claims the HTTP API's JWT authorizer has already verified (signature, issuer, expiry and
 * audience/client_id). Two checks the authorizer can't make are made here (D4):
 *
 * - token_use must be "access". The authorizer also accepts Cognito ID tokens, which carry aud = the app client ID;
 *   the Java service rejected them, and so does this.
 * - No authorizer context at all means the route was deployed without the authorizer: fail closed with 401 rather
 *   than trust an unverified request.
 *
 * Throws a 401 HttpError on any failure.
 */
export function callerOf(event: APIGatewayProxyEventV2WithJWTAuthorizer): Caller {
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  if (claims === undefined || claims === null) {
    throw unauthorized('No JWT authorizer context: is the authorizer attached to the route?');
  }

  if (claims.token_use !== 'access') {
    throw unauthorized(`Not an access token (token_use: ${String(claims.token_use)})`);
  }

  const subject = claims.sub;
  if (typeof subject !== 'string' || subject === '') {
    throw unauthorized('The token has no subject');
  }

  // Payload format 2.0 lower-cases header names.
  const match = BEARER.exec(event.headers?.authorization ?? '');
  if (match === null) {
    throw unauthorized('No bearer token in the Authorization header');
  }

  return { subject, accessToken: match[1]! };
}
