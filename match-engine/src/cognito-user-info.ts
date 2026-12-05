import type { CognitoUserInfo, UserInfoClient } from './user-service';

/** Long enough for Cognito, well inside the function's 10-second timeout. */
const TIMEOUT_MS = 5_000;

export function userInfoUrl(cognitoDomain: string): string {
  return `https://${cognitoDomain}/oauth2/userInfo`;
}

/**
 * Reads the caller's name and email from Cognito. Access tokens don't carry them, so on first registration this calls
 * the user pool's userInfo endpoint with the caller's own access token.
 */
export class CognitoUserInfoClient implements UserInfoClient {
  constructor(
    private readonly url: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async fetch(accessToken: string): Promise<CognitoUserInfo> {
    const response = await this.fetchFn(this.url, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Cognito userInfo returned HTTP ${response.status}`);
    }

    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null) {
      throw new Error('Cognito userInfo returned no object');
    }
    const { email, name } = body as Record<string, unknown>;
    return { email: typeof email === 'string' ? email : null, name: typeof name === 'string' ? name : null };
  }
}
