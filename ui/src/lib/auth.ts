import { Amplify } from 'aws-amplify';
import { fetchAuthSession } from 'aws-amplify/auth';
import 'aws-amplify/auth/enable-oauth-listener';
import { COGNITO } from '@/lib/config';

export { MATCH_ENGINE_URL } from '@/lib/config';

// Configured on the client only: tokens live in the browser (Amplify's default localStorage store, see the Cognito
// spec, D3), and nothing on the server calls Cognito.
if (typeof window !== 'undefined') {
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: COGNITO.userPoolId,
        userPoolClientId: COGNITO.clientId,
        loginWith: {
          oauth: {
            domain: COGNITO.domain,
            scopes: ['openid', 'email', 'profile'],
            redirectSignIn: [COGNITO.appUrl],
            redirectSignOut: [COGNITO.appUrl],
            responseType: 'code',
          },
        },
      },
    },
  }, { ssr: false });
}

/** The current access token, refreshed first if it has expired. Undefined when signed out. */
export async function getAccessToken(): Promise<string | undefined> {
  const { tokens } = await fetchAuthSession();
  return tokens?.accessToken?.toString();
}

/**
 * The current ID token, refreshed first if it has expired: only for live viewing's Event API, which doesn't take
 * access tokens (spec: tournament-live-viewing, D2). Undefined when signed out.
 */
export async function getIdToken(): Promise<string | undefined> {
  const { tokens } = await fetchAuthSession();
  return tokens?.idToken?.toString();
}

/**
 * The Cognito groups the signed-in user is in, from their access token: none when signed out. Joining one shows at the
 * next token refresh, or sign-in.
 */
export async function getGroups(): Promise<string[]> {
  const { tokens } = await fetchAuthSession();
  const groups = tokens?.accessToken?.payload['cognito:groups'];
  return Array.isArray(groups) ? groups.filter((group): group is string => typeof group === 'string') : [];
}

/*
 * The header loads the signed-in user's profile. "Log in" with a session already in place (the profile load failed,
 * e.g. match-engine was down) asks it to load again, on this Hub channel, rather than redirecting to Cognito: Amplify
 * refuses to start a sign-in while signed in.
 */
export const USER_CHANNEL = 'dartsy-user';
export const RELOAD_USER = 'reloadUser';

/** fetch with the caller's access token. Tokens go in the Authorization header, never in cookies. */
export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const accessToken = await getAccessToken();
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  return fetch(input, { ...init, headers });
}
