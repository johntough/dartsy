/*
 * A stand-in for the Cognito user pool, for the full-stack browser tests (docker-compose.e2e.yaml, ui/e2e-stack). Never
 * deployed. Plain Node, no dependencies: the compose file runs it in node's image.
 *
 * It signs tokens as Cognito does (RS256, with the user pool's issuer), with a key made when it starts, so no key is
 * ever committed. The local gateway checks them against its JWKS, exactly as against the real pool's; match-engine
 * reads the user's name and email from its userInfo endpoint, as from Cognito's.
 *
 *   GET  /.well-known/jwks.json  the public key (the gateway's JWKS_URL)
 *   GET  /oauth2/userInfo        the caller's sub, name and email, for a token it signed (match-engine's userInfo URL)
 *   POST /                       Cognito's API, of which only AdminDeleteUser: match-engine deleting an account
 *   POST /e2e/users              {name, email}: a new user, signed in. Returns their sub and tokens, which the tests
 *                                store as Amplify's session. Test-only: Cognito has nothing like it.
 *   GET  /health
 */
import { createSign, createVerify, generateKeyPairSync, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const ISSUER = required('ISSUER');
const CLIENT_ID = required('CLIENT_ID');
const PORT = Number(process.env.PORT || '9000');
/** As long as Cognito's default access token lifetime. */
const TOKEN_LIFETIME_SECONDS = 3600;

const KEY_ID = randomUUID();
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KEY_ID, alg: 'RS256', use: 'sig' }] };

/** The username of a user signed in with Google. */
const usernameOf = (sub) => `google_${sub.replaceAll('-', '')}`;

/** sub -> { name, email } */
const users = new Map();

const base64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

function sign(claims) {
  const unsigned = `${base64url({ alg: 'RS256', kid: KEY_ID, typ: 'JWT' })}.${base64url(claims)}`;
  return `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(privateKey, 'base64url')}`;
}

/** The claims of an unexpired access token this server signed, or undefined. */
function verifiedAccessToken(token) {
  const [header, payload, signature] = (token ?? '').split('.');
  if (!signature) return undefined;
  const valid = createVerify('RSA-SHA256').update(`${header}.${payload}`).verify(publicKey, signature, 'base64url');
  if (!valid) return undefined;
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  const now = Math.floor(Date.now() / 1000);
  return claims.token_use === 'access' && claims.exp > now ? claims : undefined;
}

/** Tokens shaped as Cognito's for a user signed in with Google. */
function tokensFor(sub, { name, email }) {
  const now = Math.floor(Date.now() / 1000);
  const username = usernameOf(sub);
  const common = { sub, iss: ISSUER, iat: now, auth_time: now, exp: now + TOKEN_LIFETIME_SECONDS };
  return {
    sub,
    username,
    accessToken: sign({
      ...common,
      token_use: 'access',
      client_id: CLIENT_ID,
      username,
      scope: 'openid email profile',
      jti: randomUUID(),
    }),
    idToken: sign({ ...common, token_use: 'id', aud: CLIENT_ID, 'cognito:username': username, name, email }),
    refreshToken: `refresh-${randomUUID()}`,
  };
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

async function readJson(req) {
  let body = '';
  for await (const chunk of req) body += chunk;
  return body ? JSON.parse(body) : {};
}

const server = createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    const route = `${req.method} ${pathname}`;
    if (route === 'GET /health') return send(res, 200, { ok: true });
    if (route === 'GET /.well-known/jwks.json') return send(res, 200, jwks);
    if (route === 'GET /oauth2/userInfo') {
      const claims = verifiedAccessToken(req.headers.authorization?.replace(/^Bearer /, ''));
      const user = claims && users.get(claims.sub);
      if (!user) return send(res, 401, { error: 'invalid_token' });
      return send(res, 200, { sub: claims.sub, username: claims.username, ...user });
    }
    if (route === 'POST /' && req.headers['x-amz-target'] === 'AWSCognitoIdentityProviderService.AdminDeleteUser') {
      const { Username } = await readJson(req);
      const sub = [...users.keys()].find((key) => usernameOf(key) === Username);
      if (sub === undefined) return send(res, 400, { __type: 'UserNotFoundException', message: 'User does not exist.' });
      users.delete(sub);
      return send(res, 200, {});
    }
    if (route === 'POST /e2e/users') {
      const { name, email } = await readJson(req);
      const sub = randomUUID();
      users.set(sub, { name, email });
      return send(res, 200, tokensFor(sub, { name, email }));
    }
    return send(res, 404, { error: `No route for ${route}` });
  } catch (error) {
    console.error(error);
    return send(res, 500, { error: 'internal' });
  }
});

server.listen(PORT, () => console.log(`fake Cognito on :${PORT}, issuer ${ISSUER}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set`);
  return value;
}
