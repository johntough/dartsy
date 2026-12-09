/*
 * The HTTP API JWT authorizer's checks, for the local gateway (D6). Never part of the Lambda image.
 *
 * Follows API Gateway's documented rules for an HTTP API JWT authorizer:
 * - the token comes from the identity source ($request.header.Authorization), with or without a "Bearer " prefix;
 * - its signature must verify against the issuer's JWKS, with an RSA algorithm;
 * - iss must equal the configured issuer exactly;
 * - aud must match one of the configured audiences; only if there's no aud, client_id must instead. Cognito access
 *   tokens have no aud, so client_id is what's checked for them;
 * - exp must be in the future, and nbf and iat (when present) not in the future.
 *
 * Like the real authorizer it does not check token_use: a Cognito ID token (aud = the app client ID) passes here. The
 * function rejects it (caller.ts).
 */
import { type JWTPayload, type JWTVerifyGetKey, errors, jwtVerify } from 'jose';

export interface AuthorizerSettings {
  /** https://cognito-idp.<region>.amazonaws.com/<poolId> */
  issuer: string;
  /** The app client IDs the authorizer accepts. */
  audience: readonly string[];
}

/** Claims as API Gateway passes them to the function in payload 2.0: every value a string. */
export type EventClaims = Record<string, string>;

export type AuthorizeResult =
  | { ok: true; claims: EventClaims; scopes: string[] }
  | { ok: false; reason: string };

const RSA_ALGORITHMS = ['RS256', 'RS384', 'RS512'];

export function issuerFor(region: string, userPoolId: string): string {
  return `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`;
}

/** The token from an Authorization header value, with the optional "Bearer " prefix removed. */
export function tokenFrom(authorization: string | undefined): string | undefined {
  const value = authorization?.trim();
  if (!value) {
    return undefined;
  }
  const match = /^Bearer\s+(.+)$/i.exec(value);
  const token = (match ? match[1]! : value).trim();
  return token === '' ? undefined : token;
}

export async function authorize(
  authorization: string | undefined,
  keys: JWTVerifyGetKey,
  settings: AuthorizerSettings,
  now: Date = new Date(),
): Promise<AuthorizeResult> {
  const token = tokenFrom(authorization);
  if (token === undefined) {
    return { ok: false, reason: 'no token in the Authorization header' };
  }

  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, keys, {
      issuer: settings.issuer,
      algorithms: RSA_ALGORITHMS,
      currentDate: now,
      // exp is required: API Gateway rejects a token without one.
      requiredClaims: ['exp'],
    }));
  } catch (error) {
    return { ok: false, reason: describe(error) };
  }

  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (typeof payload.iat === 'number' && payload.iat > nowSeconds) {
    return { ok: false, reason: 'iat is in the future' };
  }

  const audienceError = checkAudience(payload, settings.audience);
  if (audienceError !== undefined) {
    return { ok: false, reason: audienceError };
  }

  return { ok: true, claims: toEventClaims(payload), scopes: scopesOf(payload) };
}

/** aud if present, else client_id, must be one of the configured audiences. */
function checkAudience(payload: JWTPayload, audience: readonly string[]): string | undefined {
  if (payload.aud !== undefined) {
    const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    return auds.some((aud) => audience.includes(aud)) ? undefined : `aud ${JSON.stringify(payload.aud)} is not accepted`;
  }
  const clientId = payload.client_id;
  if (typeof clientId !== 'string') {
    return 'the token has neither aud nor client_id';
  }
  return audience.includes(clientId) ? undefined : `client_id ${clientId} is not accepted`;
}

/** API Gateway passes every claim as a string; an array claim (such as cognito:groups) becomes "[a b]". */
export function toEventClaims(payload: JWTPayload): EventClaims {
  const claims: EventClaims = {};
  for (const [name, value] of Object.entries(payload)) {
    if (value === undefined || value === null) {
      continue;
    }
    if (Array.isArray(value)) {
      claims[name] = `[${value.join(' ')}]`;
    } else if (typeof value === 'object') {
      claims[name] = JSON.stringify(value);
    } else {
      claims[name] = String(value);
    }
  }
  return claims;
}

function scopesOf(payload: JWTPayload): string[] {
  return typeof payload.scope === 'string' ? payload.scope.split(' ').filter(Boolean) : [];
}

function describe(error: unknown): string {
  if (error instanceof errors.JOSEError) {
    return `${error.code}: ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}
