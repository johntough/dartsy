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

/** fetch with the caller's access token. Tokens go in the Authorization header, never in cookies. */
export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const accessToken = await getAccessToken();
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  return fetch(input, { ...init, headers });
}
